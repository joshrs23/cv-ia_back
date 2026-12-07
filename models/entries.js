const mongoose = require('mongoose');

const entrySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'users',
    required: true
  },
  company: {
    type: String,
    required: true,
    trim: true
  },
  position: {
    type: String,
    required: true,
    trim: true
  },
  jobDescription: {
    type: String,
    required: true
  },
  resume: {
    type:  mongoose.Schema.Types.Mixed,
    required: true
  },
  coverLetter: {
    type:  mongoose.Schema.Types.Mixed,
    required: true
  },
  cvLanguage: {
    type: String,
    enum: ['English', 'Spanish', 'French'],
    default: 'English'
  }
}, { timestamps: true });

module.exports = require('./firestoreModel')(mongoose.model('entries', entrySchema), 'entries');
