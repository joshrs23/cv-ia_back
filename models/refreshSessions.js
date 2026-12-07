const mongoose = require('mongoose');

const refreshSessionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'users',
    required: true,
    index: true
  },
  tokenHash: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  clientType: {
    type: String,
    enum: ['web', 'mobile'],
    default: 'web'
  },
  userAgent: {
    type: String,
    default: ''
  },
  ipAddress: {
    type: String,
    default: ''
  },
  expiresAt: {
    type: Date,
    required: true,
    index: true
  },
  revokedAt: {
    type: Date,
    default: null
  },
  replacedByTokenHash: {
    type: String,
    default: ''
  }
}, { timestamps: true });

module.exports = require('./firestoreModel')(mongoose.model('refresh_sessions', refreshSessionSchema), 'refresh_sessions');
