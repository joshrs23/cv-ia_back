const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const experienceSchema = new mongoose.Schema({
  title:       { type:String, required:true },
  company:     { type:String, required:true },
  startDate:   { type:Date, required:true },
  endDate:     { type:Date },
  isCurrent:   { type:Boolean, default:false },
  location:    { type:String, default:'' }, // ciudad, país o remoto
  modality:    { type:String, enum:['On-site','Remote','Hybrid'], default:'On-site' },
  description: { type:String, default:'' }
}, { _id:false });

const educationSchema = new mongoose.Schema({
  school: { type:String, required:true },
  degree: { type:String, required:true },
  year:   { type:String, required:true }
}, { _id:false });

const projectSchema = new mongoose.Schema({
  name:        { type:String, required:true },
  role:        { type:String, default:'' },
  technologies:{ type:String, default:'' },
  description: { type:String, default:'' },
  date:        { type:String, default:'' }
}, { _id:false });

const awardSchema = new mongoose.Schema({
  title:    { type:String, required:true },
  issuer:   { type:String, required:true },
  date:     { type:String },
  details:  { type:String, default:'' }
}, { _id:false });

const userSchema = new mongoose.Schema({
  email:     { type:String, required:true, unique:true, trim:true, lowercase:true,
               validate:{ validator: v => /^[\w-.]+@([\w-]+\.)+[\w-]{2,4}$/.test(v), message:'Invalid email format.' } },
  password:  { type:String, required:true, minlength:8, maxlength:20, select:false },
  name:      { type:String, required:true, trim:true },

  // perfil profesional
  linkedin:  { type:String, default:'' },
  github:    { type:String, default:'' },
  phone:     { type:String, default:'' },
  location:  { type:String, default:'' }, // ej. Montreal, QC
  about:     { type:String, default:'' },
  skills:    { type:[String], default:[] },
  languages: { type:[String], default:[] },
  experiences: { type:[experienceSchema], default:[] },
  educations:  { type:[educationSchema], default:[] },
  projects:    { type:[projectSchema], default:[] },
  awards:      { type:[awardSchema], default:[] },
  cvPdfPath:   { type:String, default:'' },

  active: { type:Boolean, default:true },
  ftime:  { type:Boolean, default:true }
}, { timestamps:true });

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  try {
    this.password = await bcrypt.hash(this.password, 10);
    next();
  } catch (error) {
    next(error);
  }
});

userSchema.methods.comparePassword = async function (password) {
  if (!password) throw new Error('Password is required.');
  return await bcrypt.compare(password, this.password);
};

module.exports = mongoose.model('users', userSchema);
