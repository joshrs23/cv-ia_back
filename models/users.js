const mongoose = require('mongoose');
const bcrypt   = require('bcrypt');

// ── sub-schemas ────────────────────────────────────────────────
const experienceSchema = new mongoose.Schema({
  title:       { type:String, required:true },
  company:     { type:String, required:true },
  startDate:   { type:Date,   required:true },
  endDate:     { type:Date },
  description: { type:String, default:'' }
}, { _id:false });

const educationSchema = new mongoose.Schema({
  school: { type:String, required:true },
  degree: { type:String, required:true },
  year:   { type:String, required:true }
}, { _id:false });

// ── main schema ────────────────────────────────────────────────
const userSchema = new mongoose.Schema({
  email: {
    type    : String,
    required: true,
    unique  : true,
    trim    : true,
    lowercase: true,
    validate: {
      validator: v => /^[\w-.]+@([\w-]+\.)+[\w-]{2,4}$/.test(v),
      message  : 'Invalid email format.'
    }
  },
  password: {
    type     : String,
    required : true,
    minlength: 8,
    maxlength: 20,
    select   : false
  },
  name: { type:String, required:true, trim:true },

  // perfil profesional
  linkedin   : { type:String, default:'' },
  about      : { type:String, default:'' },
  skills     : { type:[String], default:[] },
  experiences: { type:[experienceSchema], default:[] },
  educations : { type:[educationSchema],  default:[] },
  cvPdfPath  : { type:String, default:'' },

  // estado
  active: { type:Boolean, default:true },
  ftime : { type:Boolean, default:true }
}, { timestamps:true });

// hash de contraseña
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
