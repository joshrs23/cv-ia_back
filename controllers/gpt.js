/*const { OpenAI } = require('openai');
const fetch      = require('node-fetch');
const Users      = require('../models/users');
const authenticate = require('../middlewares/authenticate');


const openai = new OpenAI({ apiKey:process.env.OPENAI_API_KEY, fetch });

exports.generate = [authenticate,async (req,res)=>{
  try{
    const { jobDescription } = req.body;
    if (!jobDescription) return res.status(400).json({ success:false, message:'Job description required' });

    const profile = await Users.findById(req.user.userId).select('-password');
    const prompt = `
      You are an expert resume writer. Based on the following candidate data and job description, generate::

      1. "Resume:" – an ATS-compliant resume in English tailored to the job.
      2. "Cover Letter:" – a persuasive and personalized cover letter in English.

      Candidate Profile (JSON):
      ${JSON.stringify(profile, null, 2)}

      Job Description:
      ${jobDescription}
      `;

    const completion = await openai.chat.completions.create({
      model:'gpt-4o',
      messages:[{ role:'user', content:prompt }]
    });

    const content = completion.choices[0].message.content;
    const [_, resume, cover] = content.match(/Resume:\s*([\s\S]*?)Cover Letter:\s*([\s\S]*)/) || [];

    res.json({ success:true, resume:resume?.trim()||'', coverLetter:cover?.trim()||'' });
  }catch(err){
    res.status(500).json({ success:false, message:err.message });
  }
}];
*/
// controllers/gpt.js
// controllers/gpt.js
const { Configuration, OpenAIApi } = require('openai'); // SDK 3.x
const Users        = require('../models/users');
const authenticate = require('../middlewares/authenticate');

/* ─── Instancia del cliente OpenAI ───────────────────────── */
const configuration = new Configuration({
  apiKey: process.env.OPENAI_API_KEY
});
const openai = new OpenAIApi(configuration);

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
You are an expert resume writer. Using ALL the candidate data below (do NOT omit any experience, even if it has same company look if it has different date, if it has diferentdate date put it) and the job description, produce two blocks:

1. "Resume:" – ATS-compliant, in English, tailored to the job. Show every role with exact dates.
2. "Cover Letter:" – Persuasive, in English. Replace [Current Date] with today's date.

Candidate Profile (JSON):
${JSON.stringify(profile, null, 2)}

Job Description:
${jobDescription}
      `;*/

      const prompt = `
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
      `;


      /* Llamada a Chat Completion */
      const completion = await openai.createChatCompletion({
        model   : 'gpt-4o',
        messages: [{ role: 'user', content: prompt }]
      });

      /* Extraer contenido */
      let content = completion.data.choices[0].message.content;

      /* Reemplazar [Current Date] */
      content = content.replace(/\[Current Date\]/g, today);

      /* Separar Resume / Cover */
      const [, resume, cover] =
        content.match(/Resume:\s*([\s\S]*?)Cover Letter:\s*([\s\S]*)/) || [];

      res.json({
        success    : true,
        resume     : resume?.trim()     || '',
        coverLetter: cover?.trim()      || ''
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  }
];
