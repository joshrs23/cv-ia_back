// controllers/gpt.js
const { Configuration, OpenAIApi } = require('openai'); // SDK 3.x
const Users        = require('../models/users');
const authenticate = require('../middlewares/authenticate');
const {
  validateGenerationResult,
  RETRY_PROMPT_TEMPLATE
} = require('../utils/generationResult');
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

/* ─── Controlador generate ───────────────────────────────── */
exports.generate = [
  authenticate,
  async (req, res) => {
    try {
      const { jobDescription } = req.body;
      if (!jobDescription) {
        return res
          .status(400)
          .json({ success: false, message: 'Job description required' });
      }

      // Datos del usuario sin password
      const profile = await Users.findById(req.user.userId).select('-password');


      
      const today = new Date().toLocaleDateString('en-CA', {
        year : 'numeric',
        month: 'long',
        day  : 'numeric'
      });
      /* Prompt mejorado */

      /*const prompt = `
      You are an **award-winning professional resume writer** and former
      Fortune-500 recruiter.

      --------------------------------------------
      **OUTPUT REQUIREMENTS – produce *exactly* two top-level sections:**

      1. \`Resume:\`
         * English, ATS-compliant (plain text, no tables, no images)
         * Use reverse-chronological order.
         * **DO NOT DROP** any role.  
           – If the same company appears twice with different dates, show *both* (use YYYY-MM or “Jan 2020 – Present”).  
         * For every role write 3-6 accomplishment bullets in “action → result” style.  
           – **Prioritise** bullets that prove the candidate can *excel in the target job* (hard skills, tools, metrics).  
           – Quantify impact whenever numbers are present in the data.  
         * Use all these simple section headings: “personal information”,“Professional Headline”, “Summary”, “Skills”, “Professional Experience”, “Education”, “Awards”, “Languages”, “Projects”. 
           – “personal information” → include: Name, Email, Phone, Location, LinkedIn, GitHub (one per line), and put <tag name> : value
           – “Professional Headline” → 1 concise tagline (≤ 10 words) highlighting target role + 3-4 core technologie 
           – “Summary” → 3-4 lines: years of experience, relevant domain expertise, signature strengths, core strengths, top achievements.Tailor this section to match the specific job description provided.
           – “Skills” → comma-separated list; group by category if > 15 items (e.g., Languages, Frameworks, Cloud). 
           - In “Professional Experience”, each role(* **DO NOT DROP** any role. ) must follow **this exact format**:
              <Job Title>
              <Company>, <location> (<Modality>) 
              <YYYY-MM – YYYY-MM | Present>
              - Bullet 1 (action → result, with metrics and quantify impact)
              - Bullet 2: (use varied and impactful verbs to avoid repetition)
              - Bullet n: (use varied and impactful verbs to avoid repetition)
              <Key Technologies>: tech1, tech2,..., techn 
            - In “Education”, each study must follow **this exact format**:
              <degree>
              <school>, <location> 
              <YYYY>
   
         * Keep line length ≤ 90 chars.

      2. \`Cover Letter:\`
         * English, persuasive business tone, one page max.
         * Replace the token **[Current Date]** by **${today}**.
         * Address the company generically as “Hiring Manager”.
         * First paragraph = a crisp hook (max 2 sentences) tailored to the job.
         * Body paragraphs = select 3–4 relevant job requirements that **clearly match the candidate’s actual experience**.
           – DO NOT add, invent, assume, exaggerate, or extrapolate any skills, tools, technologies, or achievements.
           – Use only what is explicitly found in the Candidate Profile JSON.
           – If a job requirement cannot be supported with information from the profile, omit it or mention willingness to learn.
           – All examples must be directly traceable to the data provided in the Candidate Profile.
         * Closing paragraph = polite call to action + signature “Sincerely, <Name>”.

      --------------------------------------------
      **INPUT DATA – use EVERYTHING below (do NOT hallucinate, do NOT discard):**

      Candidate Profile (JSON):
      \`\`\`json
      ${JSON.stringify(profile, null, 2)}
      \`\`\`

      Job Description:
      """
      ${jobDescription}
      """

      Remember: no HTML, no markdown bold (**). Output *only* the two requested blocks in the order specified.
      `;*/

      const prompt = `
      You are an **award-winning professional resume writer** and former.

      Your task: return a single JSON object with three top-level keys: "schemaVersion", "resume", and "coverLetter".
      Output ONLY raw JSON. Do not include markdown fences (\`\`\`), comments, or extra text. 
      The response must be valid JSON.parse(...) output and must satisfy the exact contract below.
      Do not omit required fields. Use [] for empty arrays and "" for empty string fields when needed.
      Do not add keys outside this structure.
      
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
            "Body paragraph 1 : Hook paragraph (<= 2 sentences)",
            "Body paragraph 2: link requirement -> actual experience",
            "Body paragraph 3: link requirement -> actual experience",
            "Body paragraph 4: optional, or willingness to learn"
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
        - It must be persuasive but only use candidate’s actual data.
        - Must reference only real data from Candidate Profile JSON.  
        - If a job requirement is missing, mention “willingness to learn” instead of inventing. 

      Candidate Profile (JSON):
      \`\`\`json
      ${JSON.stringify(profile, null, 2)}
      \`\`\`

      Job Description:
      """
      ${jobDescription}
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



