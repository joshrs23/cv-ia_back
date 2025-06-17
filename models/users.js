const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    validate: {
      validator: (email) => /^[\w-.]+@([\w-]+\.)+[\w-]{2,4}$/.test(email),
      message: 'Invalid email format.'
    }
  },
  password: {
    type: String,
    required: true,
    minlength: 8,
    maxlength: 20,
    select: false
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  linkedin: {
    type: String,
    default: ''
  },
  about: {
    type: String,
    default: ''
  },
  skills: [String],
  experiences: [Object],
  educations: [Object],
  active: {
    type: Boolean,
    default: true
  },
  ftime: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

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