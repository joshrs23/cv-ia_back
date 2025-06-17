const express = require('express');
const router = express.Router();
const { addEntry, getEntries, deleteEntry } = require('../controllers/entries');
const authenticate = require('../middlewares/authenticate');

router.post('/add', authenticate, addEntry);
router.get('/list', authenticate, getEntries);
router.post('/delete', authenticate, deleteEntry);

module.exports = router;