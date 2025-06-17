const express = require('express');
const router = express.Router();
const { register, login, getProfile, updateProfile } = require('../controllers/users');

router.post('/register', register);
router.post('/login', login);
router.get('/me', getProfile);
router.post('/update', updateProfile);

module.exports = router;