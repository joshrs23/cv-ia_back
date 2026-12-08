const express = require('express');
const router = express.Router();
const { getProfile, updateProfile,
        importLinkedIn, uploadPdf, importCvStructured } = require('../controllers/users');
const gpt = require('../controllers/gpt');

// profile
router.get ('/me',    getProfile);
router.post('/update', updateProfile);

// extra
router.post('/import',    importLinkedIn);
router.post('/upload-cv', uploadPdf);
router.post('/import-cv', importCvStructured);

// GPT
router.post('/generate',  gpt.generate);

module.exports = router;
