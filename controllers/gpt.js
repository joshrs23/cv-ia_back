// controllers/gpt.js
const { Configuration, OpenAIApi } = require('openai'); // SDK 3.x
const Users        = require('../models/users');
const authenticate = require('../middlewares/authenticate');
const {
  validateGenerationResult,
  RETRY_PROMPT_TEMPLATE
} = require('../utils/generationResult');
const { validateProfileImportResult } = require('../utils/profileImportResult');
const { calculateProfileCompletion } = require('../utils/profileCompletion');
const { logContractEvent } = require('../utils/contractLogger');

/* ─── Instancia del cliente OpenAI ───────────────────────── */
const configuration = new Configuration({
  apiKey: process.env.OPENAI_API_KEY
});
const openai = new OpenAIApi(configuration);

async function requestStructuredGeneration(prompt, maxAttempts = 2, context = {}) {
  const messages = [{ role: 'user', content: prompt }];
  const userId = context.userId || 'unknown';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const completion = await openai.createChatCompletion({
      model: 'gpt-4o',
      messages
    });

    let content = completion.data.choices[0].message.content || '';
    content = content.replace(/```json/gi, '').replace(/```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (error) {
      console.error('[gpt.generate] JSON parse failed', {
        attempt,
        message: error.message,
        preview: content.slice(0, 500)
      });
      await logContractEvent('parse_fail', {
        userId,
        attempt,
        maxAttempts,
        message: error.message,
        preview: content.slice(0, 500)
      });

      if (attempt === maxAttempts) {
        await logContractEvent('final_fail', {
          userId,
          attempt,
          maxAttempts,
          message: 'Invalid JSON from AI after max retries',
          preview: content.slice(0, 500)
        });
        return {
          success: false,
          message: 'Invalid JSON from AI',
          content
        };
      }

      messages.push({ role: 'assistant', content });
      messages.push({
        role: 'user',
        content: RETRY_PROMPT_TEMPLATE.replace(
          '{{validation_errors}}',
          `JSON parse error: ${error.message}`
        )
      });
      continue;
    }

    const validation = validateGenerationResult(parsed);
    if (validation.valid) {
      await logContractEvent('success', {
        userId,
        attempt,
        maxAttempts,
        schemaVersion: validation.data?.schemaVersion || '',
        message: 'Contract validation passed'
      });
      return {
        success: true,
        data: validation.data
      };
    }

    console.error('[gpt.generate] Contract validation failed', {
      attempt,
      errors: validation.errors,
      preview: content.slice(0, 500)
    });
    await logContractEvent('validation_fail', {
      userId,
      attempt,
      maxAttempts,
      schemaVersion: parsed?.schemaVersion || '',
      errors: validation.errors,
      message: 'AI response failed strict-core contract',
      preview: content.slice(0, 500)
    });

    if (attempt === maxAttempts) {
      await logContractEvent('final_fail', {
        userId,
        attempt,
        maxAttempts,
        schemaVersion: parsed?.schemaVersion || '',
        errors: validation.errors,
        message: 'Contract validation failed after max retries',
        preview: content.slice(0, 500)
      });
      return {
        success: false,
        message: 'AI response failed contract validation',
        errors: validation.errors,
        content
      };
    }

    messages.push({ role: 'assistant', content });
    messages.push({
      role: 'user',
      content: RETRY_PROMPT_TEMPLATE.replace(
        '{{validation_errors}}',
        validation.errors.join('\n')
      )
    });
  }

  return {
    success: false,
    message: 'AI generation failed unexpectedly'
  };
}

async function requestStructuredProfileImport(rawText, maxAttempts = 2) {
  const basePrompt = `
You are a strict profile data extractor.
Return ONLY raw JSON (no markdown, no comments).

Extract and normalize profile data from the CV text into this exact schema:
{
  "schemaVersion": "1.0",
  "linkedin": "string",
  "github": "string",
  "phone": "string",
  "location": "string",
  "about": "string",
  "skills": ["string"],
  "languages": [{ "name": "string", "level": "A1|A2|B1|B2|C1|C2|Native" }],
  "experiences": [
    {
      "title": "string",
      "company": "string",
      "startDate": "YYYY-MM",
      "endDate": "YYYY-MM|Present|",
      "isCurrent": false,
      "location": "string",
      "modality": "On-site|Remote|Hybrid",
      "description": "string",
      "technologies": ["string"],
      "achievements": ["string"]
    }
  ],
  "educations": [{ "school": "string", "degree": "string", "year": "string", "location": "string" }],
  "projects": [{ "name": "string", "role": "string", "technologies": "string", "description": "string", "date": "string" }],
  "awards": [{ "title": "string", "issuer": "string", "date": "string", "details": "string" }]
}

Rules:
- Do not invent facts.
- Use empty string/[] when unknown.
- Keep dates as YYYY-MM when possible.
- For current roles use "Present" and isCurrent=true.

CV text:
"""
${rawText}
"""
`;

  const messages = [{ role: 'user', content: basePrompt }];

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const completion = await openai.createChatCompletion({
      model: 'gpt-4o',
      messages
    });
    let content = completion.data.choices[0].message.content || '';
    content = content.replace(/```json/gi, '').replace(/```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (error) {
      if (attempt === maxAttempts) {
        return { success: false, message: `Import JSON parse failed: ${error.message}` };
      }
      messages.push({ role: 'assistant', content });
      messages.push({
        role: 'user',
        content: `Your last response was invalid JSON: ${error.message}. Return only valid JSON for the exact schema.`
      });
      continue;
    }

    const validation = validateProfileImportResult(parsed);
    if (validation.valid) {
      return { success: true, data: validation.data };
    }

    if (attempt === maxAttempts) {
      return { success: false, message: 'Import result failed contract validation.', errors: validation.errors };
    }
    messages.push({ role: 'assistant', content });
    messages.push({
      role: 'user',
      content: `Your JSON failed validation. Fix strictly and return only valid JSON.\n${validation.errors.join('\n')}`
    });
  }

  return { success: false, message: 'Unexpected profile import failure.' };
}

exports.extractProfileFromCvText = async (rawText, maxAttempts = 2) => {
  return requestStructuredProfileImport(rawText, maxAttempts);
};

/* ─── Controlador generate ───────────────────────────────── */
exports.generate = [
  authenticate,
  async (req, res) => {
    try {
      const { jobDescription, outputLanguage, translateJobTitles } = req.body;
      if (!jobDescription) {
        return res
          .status(400)
          .json({ success: false, message: 'Job description required' });
      }
      const trimmedJobDescription = String(jobDescription).trim();
      const minJobDescriptionLength = Number(process.env.MIN_JOB_DESCRIPTION_LENGTH || 400);
      if (trimmedJobDescription.length < minJobDescriptionLength) {
        return res.status(400).json({
          success: false,
          code: 'JOB_DESCRIPTION_TOO_SHORT',
          message: `Job description must be at least ${minJobDescriptionLength} characters. Current length: ${trimmedJobDescription.length}.`,
          minimumRequired: minJobDescriptionLength,
          currentLength: trimmedJobDescription.length
        });
      }
      const allowedLanguages = ['English', 'Spanish', 'French'];

      // Datos del usuario sin password
      const profile = await Users.findById(req.user.userId).select('-password');
      const minCompletion = Number(process.env.MIN_PROFILE_COMPLETION_PERCENT || 50);
      const profileCompletion = calculateProfileCompletion(profile || {});
      if (profileCompletion.percent < minCompletion) {
        return res.status(400).json({
          success: false,
          code: 'PROFILE_INCOMPLETE',
          message: `Your profile is ${profileCompletion.percent}% complete. Minimum required is ${minCompletion}%.`,
          profileCompletion,
          minimumRequired: minCompletion
        });
      }

      const selectedLanguage = allowedLanguages.includes(outputLanguage)
        ? outputLanguage
        : (allowedLanguages.includes(profile?.cvLanguage) ? profile.cvLanguage : 'English');
      const translateJobTitlesInstruction = (translateJobTitles === true)
        ? 'Translate job titles to the selected language, but keep company names unchanged.'
        : '';


      
      const today = new Date().toLocaleDateString('en-CA', {
        year : 'numeric',
        month: 'long',
        day  : 'numeric'
      });

      const prompt = `
      You are an **award-winning professional resume writer** and former.

      Your task: return a single JSON object with three top-level keys: "schemaVersion", "resume", and "coverLetter".
      Language requirement: return all textual content in ${selectedLanguage}. This requirement overrides any default language mentions.
      Output ONLY raw JSON. Do not include markdown fences (\`\`\`), comments, or extra text. 
      The response must be valid JSON.parse(...) output and must satisfy the exact contract below.
      Do not omit required fields. Use [] for empty arrays and "" for empty string fields when needed.
      Do not add keys outside this structure.
      Use plain punctuation and avoid special symbols (for example: →, ⇒, •, ✓, em dash).
      ${translateJobTitlesInstruction}
      
      Follow exactly the schema below.

      {
        "schemaVersion": "1.0",
        "resume": {
          "personalInformation": {
            "name": "string",
            "email": "string",
            "phone": "string",
            "location": "string",
            "linkedin": "string",
            "github": "string"
          },
          "professionalHeadline": "string (≤ 10 words, must include target role + 3–4 core technologies)",
          "summary": "string (3–4 lines, ATS-compliant, tailored to job description)",
          "skills": {
            "CategoryName1": ["skill11","skill12,...,skill1n"],
            "CategoryName2": ["skill21","skill22...,skill2n"],
            ....,
            "CategoryNamen": ["skilln1","skilln2...,skillnn"]
          },
          "professionalExperience": [
            {
              "title": "string",
              "company": "string",
              "location": "string",
              "modality": "string",
              "startDate": "YYYY-MM",
              "endDate": "YYYY-MM | Present",
              "responsibilities": [
                "Bullet 1: action → quantified result",
                "Bullet 2: varied impactful verb",
                "Bullet n: follow action/result pattern"
              ],
              "technologies": ["string"]
            }
          ],
          "additionalExperience": [
            "Title, Company – Location, YYYY–YYYY",
            "Title, Company – Location, YYYY–YYYY"
          ],
          "education": [
            {
              "degree": "string",
              "school": "string",
              "location": "string",
              "year": "YYYY"
            }
          ],
          "awards": [
            { "title": "string", "issuer": "string", "date": "YYYY", "details": "string" }
          ],
          "languages": [
            { "name": "string", "level": "string" }
          ],
          "projects": [
            { "name": "string", "role": "string", "technologies": "string", "description": "string", "date": "string" }
          ]
        },
        "coverLetter": {
          "date": "${today}",
          "recipient": "Hiring Manager",
          "body": [
            "Body paragraph 1 : Hook paragraph (2 sentences)",
            "Body paragraph 2: link requirement -> actual experience (2 sentences)",
            "Body paragraph 3: link requirement -> actual experience (2 sentences)",
            "Body paragraph 4: willingness to learn + current availability (no invented facts)."
          ],
          "closing": "Sincerely, <Name>"
        }
      }

      STRICT RULES:
      1. All text must be in English, ATS-compliant (plain text, no tables, no images).
      2. Fill **every field with information available in Candidate Profile JSON** and Job Description.
      3. DO NOT hallucinate data not present.
      4. For professionalExperience:
         – Include only the **4 most recent or most relevant roles** with full details (title, company, dates, responsibilities, technologies).  
         – If there are more than 4 roles in the Candidate Profile, move the rest to "additionalExperience" using compact format: "Title, Company – Location, YYYY–YYYY".
         – Keep exact dates, reverse chronological order. If same company appears twice with different dates, include both.
      5. Responsibilities bullets: each must be "action → result", quantify impact when possible, vary verbs, do not invent new responsibilities, technologies, or results. 
      6. Professional Headline: ≤10 words, include target role + 3–4 core technologies.
      7. Summary: 3–4 lines, include years of experience, domain expertise, achievements, tailored to job.
      8. Skills: 
        -group dynamically by categories into JSON {Category:[skills]}.
        - Must only come from Candidate Profile JSON "skills".  
      9. Do not invent/exaggerate skills or experiences. If job requirement not covered, either omit or state willingness to learn.
      10. Never drop, merge, or skip any role, project, education, award, or language.  
      11. Cover letter:
        - In coverLetter.body, do not include labels such as "Body paragraph 1/2/3/4"; return only natural paragraph text.
        - It must be persuasive but only use candidate’s actual data.
        - Must reference only real data from Candidate Profile JSON.  
        - If a job requirement is missing, mention “willingness to learn” instead of inventing. 

      12. Use proper capitalization for company names (avoid all-lowercase formatting).

      Candidate Profile (JSON):
      \`\`\`json
      ${JSON.stringify(profile, null, 2)}
      \`\`\`

      Job Description:
      """
      ${trimmedJobDescription}
      """
      `;
      const generation = await requestStructuredGeneration(prompt, 2, {
        userId: req.user.userId
      });
      if (!generation.success) {
        return res.status(500).json(generation);
      }

      const data = generation.data;

      res.json({
        success: true,
        schemaVersion: data.schemaVersion,
        resume: data.resume,
        coverLetter: data.coverLetter
      });

    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  }
];






