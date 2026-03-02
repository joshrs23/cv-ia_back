const jwt          = require('jsonwebtoken');
const Users        = require('../models/users');
const authenticate = require('../middlewares/authenticate');
const pdfParse     = require('pdf-parse');
const multer       = require('multer');
const path         = require('path');
const fs           = require('fs');
const ALLOWED_CV_LANGUAGES = ['English', 'Spanish', 'French'];

function sanitizeCvLanguage(value) {
  return ALLOWED_CV_LANGUAGES.includes(value) ? value : 'English';
}

// ── multer para CV ─────────────────────────────────────────────
const upload = multer({ dest:path.join(__dirname,'..','uploads') });

// ── REGISTER ───────────────────────────────────────────────────
exports.register = async (req,res)=>{
  try{
    const { name, email, password, cvLanguage } = req.body;
    if(!name||!email||!password)
      return res.status(400).json({ success:false, message:'All fields required' });

    if (await Users.findOne({ email }))
      return res.json({ success:false, message:'Email already registered' });

    const user  = await Users.create({
      name,
      email,
      password,
      cvLanguage: sanitizeCvLanguage(cvLanguage)
    });
    const token = jwt.sign({ userId:user._id }, process.env.JWT_SECRET);

    res.json({
      success:true,
      token,
      user:{ id:user._id, name:user.name, email:user.email, cvLanguage: user.cvLanguage || 'English' }
    });
  }catch(err){
    res.status(500).json({ success:false, message:'Error: '+err.message });
  }
};

// ── LOGIN ──────────────────────────────────────────────────────
exports.login = async (req,res)=>{
  try{
    const { email, password } = req.body;
    if(!email||!password)
      return res.status(400).json({ success:false, message:'Email and password required' });

    const user = await Users.findOne({ email }).select('+password');
    if(!user||!user.active) return res.json({ success:false, message:'Invalid credentials' });

    if(!await user.comparePassword(password))
      return res.json({ success:false, message:'Incorrect password' });

    const token = jwt.sign({ userId:user._id }, process.env.JWT_SECRET);
    res.json({
      success:true,
      token,
      user:{ id:user._id, name:user.name, email:user.email, cvLanguage: user.cvLanguage || 'English' }
    });
  }catch(err){
    res.status(500).json({ success:false, message:'Error: '+err.message });
  }
};

// ── GET PROFILE ────────────────────────────────────────────────
exports.getProfile = [authenticate, async (req,res)=>{
  try{
    const user = await Users.findById(req.user.userId).select('-password');
    if(!user) return res.json({ success:false, message:'User not found' });
    res.json({ success:true, user });
  }catch(err){
    res.status(500).json({ success:false, message:'Error: '+err.message });
  }
}];

// ── UPDATE PROFILE ─────────────────────────────────────────────
exports.updateProfile = [authenticate, async (req,res)=>{
  try{
    const updateData = { ...req.body, ftime:false };
    if ('cvLanguage' in updateData) {
      updateData.cvLanguage = sanitizeCvLanguage(updateData.cvLanguage);
    }
    await Users.findByIdAndUpdate(req.user.userId, updateData, { runValidators: true });
    res.json({ success:true, message:'Profile updated' });
  }catch(err){
    res.status(500).json({ success:false, message:'Error: '+err.message });
  }
}];

// ── IMPORT LINKEDIN (texto) ────────────────────────────────────
exports.importLinkedIn = [authenticate, async (req,res)=>{
  const { linkedinText } = req.body;
  if(!linkedinText) return res.json({ success:false, message:'No text provided' });

  const lines = linkedinText.split('\n').map(l=>l.trim()).filter(Boolean);
  const about = lines[0];
  const skills = lines.find(l=>/^skills:/i.test(l))
                     ?.replace(/skills:/i,'')
                     .split(',').map(s=>s.trim()) || [];

  await Users.findByIdAndUpdate(req.user.userId, { about, skills, ftime:false });
  res.json({ success:true, message:'LinkedIn data imported' });
}];

// ── UPLOAD PDF CV ──────────────────────────────────────────────
exports.uploadPdf = [
  authenticate,
  upload.single('cv'),
  async (req,res)=>{
    if(!req.file) return res.json({ success:false, message:'PDF missing' });

    const data   = fs.readFileSync(req.file.path);
    const parsed = await pdfParse(data);

    await Users.findByIdAndUpdate(
      req.user.userId,
      { cvPdfPath:req.file.filename, about:parsed.text.slice(0,500), ftime:false }
    );
    res.json({ success:true, message:'PDF uploaded & parsed' });
  }
];
