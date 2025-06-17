const express = require('express');
const { generate } = require('../controllers/gpt');
const authenticate = require('../middlewares/authenticate');
const router = express.Router();
router.post('/generate', authenticate, generate);
module.exports = router;