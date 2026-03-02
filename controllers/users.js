const jwt          = require('jsonwebtoken');
const Users        = require('../models/users');
const authenticate = require('../middlewares/authenticate');
const pdfParse     = require('pdf-parse');
const multer       = require('multer');
const path         = require('path');
const fs           = require('fs');
const mammoth      = require('mammoth');
const { extractProfileFromCvText } = require('./gpt');
const { calculateProfileCompletion } = require('../utils/profileCompletion');
const ALLOWED_CV_LANGUAGES = ['English', 'Spanish', 'French'];

function sanitizeCvLanguage(value) {
  return ALLOWED_CV_LANGUAGES.includes(value) ? value : 'English';
}

// ── multer para CV ─────────────────────────────────────────────
const upload = multer({ dest:path.join(__dirname,'..','uploads') });
const uploadImport = multer({
  dest: path.join(__dirname, '..', 'uploads'),
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowedExt = ['.pdf', '.doc', '.docx'];
    if (!allowedExt.includes(ext)) {
      return cb(new Error('Only PDF or Word (.doc, .docx) files are allowed.'));
    }
    cb(null, true);
  }
});

const ALLOWED_LANGUAGE_LEVELS = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Native']);
const ALLOWED_MODALITIES = new Set(['On-site', 'Remote', 'Hybrid']);

function cleanString(value) {
  return String(value || '').trim();
}

function uniqueStrings(values = []) {
  return [...new Set(values.map(cleanString).filter(Boolean))];
}

function toExperienceDate(value) {
  const raw = cleanString(value);
  if (!raw) return null;
  const short = raw.slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(short)) {
    return new Date(`${short}-01T00:00:00.000Z`);
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function parseCvDocument(filePath, originalName = '') {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') {
    const data = fs.readFileSync(filePath);
    return pdfParse(data).then((parsed) => parsed.text || '');
  }
  if (ext === '.docx') {
    return mammoth.extractRawText({ path: filePath }).then((result) => result.value || '');
  }
  if (ext === '.doc') {
    throw new Error('Legacy .doc is not supported for parsing. Please upload .docx or .pdf.');
  }
  throw new Error('Unsupported file type. Use PDF or Word (.docx).');
}

function normalizeImportedProfile(data) {
  const normalized = {
    linkedin: cleanString(data.linkedin),
    github: cleanString(data.github),
    phone: cleanString(data.phone),
    location: cleanString(data.location),
    about: cleanString(data.about),
    skills: uniqueStrings(data.skills || []),
    languages: (Array.isArray(data.languages) ? data.languages : [])
      .map((item) => ({
        name: cleanString(item.name),
        level: ALLOWED_LANGUAGE_LEVELS.has(cleanString(item.level)) ? cleanString(item.level) : 'B1'
      }))
      .filter((item) => item.name),
    experiences: (Array.isArray(data.experiences) ? data.experiences : [])
      .map((item) => {
        const startDate = toExperienceDate(item.startDate);
        const endRaw = cleanString(item.endDate);
        const isCurrent = Boolean(item.isCurrent) || endRaw.toLowerCase() === 'present';
        return {
          title: cleanString(item.title),
          company: cleanString(item.company),
          startDate,
          endDate: isCurrent ? undefined : toExperienceDate(endRaw),
          isCurrent,
          location: cleanString(item.location),
          modality: ALLOWED_MODALITIES.has(cleanString(item.modality)) ? cleanString(item.modality) : 'On-site',
          description: cleanString(item.description),
          technologies: uniqueStrings(item.technologies || []),
          achievements: uniqueStrings(item.achievements || [])
        };
      })
      .filter((item) => item.title && item.company && item.startDate),
    educations: (Array.isArray(data.educations) ? data.educations : [])
      .map((item) => ({
        school: cleanString(item.school),
        degree: cleanString(item.degree),
        year: cleanString(item.year).slice(0, 4),
        location: cleanString(item.location)
      }))
      .filter((item) => item.school && item.degree && item.year),
    projects: (Array.isArray(data.projects) ? data.projects : [])
      .map((item) => ({
        name: cleanString(item.name),
        role: cleanString(item.role),
        technologies: cleanString(item.technologies),
        description: cleanString(item.description),
        date: cleanString(item.date)
      }))
      .filter((item) => item.name),
    awards: (Array.isArray(data.awards) ? data.awards : [])
      .map((item) => ({
        title: cleanString(item.title),
        issuer: cleanString(item.issuer),
        date: cleanString(item.date),
        details: cleanString(item.details)
      }))
      .filter((item) => item.title && item.issuer)
  };
  return normalized;
}

function mergeUniqueBySignature(current = [], incoming = [], signatureFn) {
  const map = new Map();
  current.forEach((item) => map.set(signatureFn(item), item));
  incoming.forEach((item) => {
    const key = signatureFn(item);
    if (!map.has(key)) map.set(key, item);
  });
  return Array.from(map.values());
}

function applyImportedProfile(user, imported) {
  if (!cleanString(user.linkedin) && imported.linkedin) user.linkedin = imported.linkedin;
  if (!cleanString(user.github) && imported.github) user.github = imported.github;
  if (!cleanString(user.phone) && imported.phone) user.phone = imported.phone;
  if (!cleanString(user.location) && imported.location) user.location = imported.location;
  if (!cleanString(user.about) && imported.about) user.about = imported.about;

  user.skills = uniqueStrings([...(user.skills || []), ...(imported.skills || [])]);
  user.languages = mergeUniqueBySignature(
    user.languages || [],
    imported.languages || [],
    (item) => cleanString(item.name).toLowerCase()
  );
  user.experiences = mergeUniqueBySignature(
    user.experiences || [],
    imported.experiences || [],
    (item) => `${cleanString(item.title).toLowerCase()}|${cleanString(item.company).toLowerCase()}|${new Date(item.startDate).toISOString().slice(0, 10)}`
  );
  user.educations = mergeUniqueBySignature(
    user.educations || [],
    imported.educations || [],
    (item) => `${cleanString(item.school).toLowerCase()}|${cleanString(item.degree).toLowerCase()}|${cleanString(item.year)}`
  );
  user.projects = mergeUniqueBySignature(
    user.projects || [],
    imported.projects || [],
    (item) => cleanString(item.name).toLowerCase()
  );
  user.awards = mergeUniqueBySignature(
    user.awards || [],
    imported.awards || [],
    (item) => `${cleanString(item.title).toLowerCase()}|${cleanString(item.issuer).toLowerCase()}`
  );

  user.ftime = false;
}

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
    const profileCompletion = calculateProfileCompletion(user);

    res.json({
      success:true,
      token,
      user:{
        id:user._id,
        name:user.name,
        email:user.email,
        cvLanguage: user.cvLanguage || 'English',
        profileCompletion
      },
      profileCompletion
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
    const profileCompletion = calculateProfileCompletion(user);
    res.json({
      success:true,
      token,
      user:{
        id:user._id,
        name:user.name,
        email:user.email,
        cvLanguage: user.cvLanguage || 'English',
        profileCompletion
      },
      profileCompletion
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
    const profileCompletion = calculateProfileCompletion(user);
    res.json({ success:true, user, profileCompletion });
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

exports.importCvStructured = [
  authenticate,
  uploadImport.single('cv'),
  async (req, res) => {
    let tmpPath = '';
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'File missing' });
      }

      tmpPath = req.file.path;
      const text = await parseCvDocument(req.file.path, req.file.originalname);
      if (!cleanString(text)) {
        return res.status(400).json({ success: false, message: 'Could not extract readable text from file.' });
      }

      const extraction = await extractProfileFromCvText(text, 2);
      if (!extraction.success) {
        return res.status(422).json({
          success: false,
          message: extraction.message || 'Structured import failed',
          errors: extraction.errors || []
        });
      }

      const normalized = normalizeImportedProfile(extraction.data);
      const user = await Users.findById(req.user.userId);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      applyImportedProfile(user, normalized);
      user.cvPdfPath = req.file.filename;
      await user.save();

      res.json({
        success: true,
        message: 'CV imported and merged into profile.',
        imported: {
          skills: normalized.skills.length,
          languages: normalized.languages.length,
          experiences: normalized.experiences.length,
          educations: normalized.educations.length,
          projects: normalized.projects.length,
          awards: normalized.awards.length
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message || 'CV import failed' });
    } finally {
      if (tmpPath && fs.existsSync(tmpPath)) {
        fs.unlink(tmpPath, () => {});
      }
    }
  }
];
