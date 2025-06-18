const express = require('express');
const router = express.Router();
const { register, login,
        getProfile, updateProfile,
        importLinkedIn, uploadPdf } = require('../controllers/users');
const gpt = require('../controllers/gpt');

// auth
router.post('/register', register);
router.post('/login',    login);

// profile
router.get ('/me',    getProfile);
router.post('/update', updateProfile);

// extra
router.post('/import',    importLinkedIn);
router.post('/upload-cv', uploadPdf);

// GPT
router.post('/generate',  gpt.generate);

module.exports = router;
