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
const { Configuration, OpenAIApi } = require('openai');   // ← SDK 3.x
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

      /* Prompt */
      const prompt = `
        You are an expert resume writer. Based on the following candidate data and job description, generate:

        1. "Resume:" – an ATS-compliant resume in English tailored to the job.
        2. "Cover Letter:" – a persuasive and personalized cover letter in English.

        Candidate Profile (JSON):
        ${JSON.stringify(profile, null, 2)}

        Job Description:
        ${jobDescription}
      `;

      /* Llamada a chat completion */
      const completion = await openai.createChatCompletion({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: prompt }]
      });

      const content = completion.data.choices[0].message.content;

      /* Parsear respuesta */
      const [, resume, cover] =
        content.match(/Resume:\s*([\s\S]*?)Cover Letter:\s*([\s\S]*)/) || [];

      res.json({
        success: true,
        resume: resume?.trim() || '',
        coverLetter: cover?.trim() || ''
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  }
];
