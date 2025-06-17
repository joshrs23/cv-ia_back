const { OpenAI } = require('openai');
const fetch = require('node-fetch');
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, fetch: fetch });

exports.generate = async (req,res)=>{
  try{
    const { job } = req.body;
    const profile = await require('../models/users').findById(req.user.userId).select('-password');
    if(!job) return res.status(400).json({ success:false,message:'Job description required'});
    const prompt = `Perfil: ${JSON.stringify(profile)}\n\nPuesto: ${job}\n\n1. CV formato ATS.\n2. Carta presentación.`;
    const completion = await openai.chat.completions.create({ model:'gpt-4o', messages:[{ role:'user', content:prompt }] });
    const output = completion.choices[0].message.content;
    const [resume, cover] = output.split(/\n\nCarta de presentación[:\s]/i);
    res.json({ success:true, resume:resume.trim(), coverLetter:(cover||'').trim() });
  }catch(err){ res.status(500).json({ success:false,message:err.message }); }
};