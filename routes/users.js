const express = require('express');
const router = express.Router();
const { loginRateLimit, refreshRateLimit } = require('../middlewares/rateLimit');
const { register, login, refreshSession, logout, logoutAll,
        getProfile, updateProfile,
        importLinkedIn, uploadPdf, importCvStructured } = require('../controllers/users');
const gpt = require('../controllers/gpt');

// auth
router.post('/register', loginRateLimit, register);
router.post('/login',    loginRateLimit, login);
router.post('/refresh',  refreshRateLimit, refreshSession);
router.post('/logout',   logout);
router.post('/logout-all', logoutAll);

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
