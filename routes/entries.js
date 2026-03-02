const express = require('express');
const router = express.Router();
const {
  addEntry,
  getEntries,
  deleteEntry,
  getEntryById,
  updateEntry
} = require('../controllers/entries');
const authenticate = require('../middlewares/authenticate');

router.post('/add', authenticate, addEntry);
router.get('/list', authenticate, getEntries);
router.post('/delete', authenticate, deleteEntry);
router.get('/:id', authenticate, getEntryById);
router.post('/update', authenticate, updateEntry);

module.exports = router;
