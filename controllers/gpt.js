const { OpenAI } = require('openai');
const fetch      = require('node-fetch');
const Users      = require('../models/users');
const authenticate = require('../middlewares/authenticate');

//sino probar actualizar y borrar eso
if (typeof global.Headers === 'undefined') {
  global.Headers = fetch.Headers;
}

if (typeof global.Blob === 'undefined') {
  global.Blob = fetch.Blob;
}
//sino probar actualizar y borrar eso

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
