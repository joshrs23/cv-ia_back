const mongoose = require('mongoose');

// Subesquemas
const experienceSchema = new mongoose.Schema({
  title:       { type: String, required: true },
  company:     { type: String, required: true },
  startDate:   { type: Date, required: true },
  endDate:     { type: Date },
  isCurrent:   { type: Boolean, default: false },
  location:    { type: String, default: '' },
  modality:    { type: String, enum: ['On-site', 'Remote', 'Hybrid'], default: 'On-site' },
  description: { type: String, default: '' },
  technologies: { type: [String], default: [] },     
  achievements: { type: [String], default: [] } 
}, { _id: false });

const educationSchema = new mongoose.Schema({
  school: { type: String, required: true },
  degree: { type: String, required: true },
  year:   { type: String, required: true },
  location: { type: String, default: '' }
}, { _id: false });

const projectSchema = new mongoose.Schema({
  name:         { type: String, required: true },
  role:         { type: String, default: '' },
  technologies: { type: String, default: '' },
  description:  { type: String, default: '' },
  date:         { type: String, default: '' }
}, { _id: false });

const awardSchema = new mongoose.Schema({
  title:   { type: String, required: true },
  issuer:  { type: String, required: true },
  date:    { type: String },
  details: { type: String, default: '' }
}, { _id: false });

const languageSchema = new mongoose.Schema({
  name:  { type: String, required: true },
  level: { type: String, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Native'], default: 'B1' }
}, { _id: false });

// Modelo principal
const userSchema = new mongoose.Schema({
  email:    { type: String, required: true, unique: true, lowercase: true, trim: true },
  name:     { type: String, required: true },

  linkedin: { type: String, default: '' },
  github:   { type: String, default: '' },
  phone:    { type: String, default: '' },
  location: { type: String, default: '' },
  about:    { type: String, default: '' },
  cvLanguage: { type: String, enum: ['English', 'Spanish', 'French'], default: 'English' },

  skills:     { type: [String], default: [] },
  languages:  { type: [languageSchema], default: [] },
  experiences:{ type: [experienceSchema], default: [] },
  educations: { type: [educationSchema], default: [] },
  projects:   { type: [projectSchema], default: [] },
  awards:     { type: [awardSchema], default: [] },

  cvPdfPath:  { type: String, default: '' },
  active:     { type: Boolean, default: true },
  ftime:      { type: Boolean, default: true }
}, { timestamps: true });

module.exports = require('./firestoreModel')(mongoose.model('users', userSchema), 'users');
