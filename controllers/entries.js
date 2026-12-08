const Entries = require('../models/entries');
const Users = require('../models/users');
const { validateGenerationResult } = require('../utils/generationResult');
const { listHistoryPage } = require('../utils/historyPagination');
const ALLOWED_CV_LANGUAGES = ['English', 'Spanish', 'French'];

function sanitizeCvLanguage(value) {
  return ALLOWED_CV_LANGUAGES.includes(value) ? value : 'English';
}

function normalizeWhitespace(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function capitalizeAlphaSequence(sequence) {
  return sequence.charAt(0).toUpperCase() + sequence.slice(1).toLowerCase();
}

function normalizeToken(token) {
  const clean = normalizeWhitespace(token);
  if (!clean) return '';

  // Keep already-uppercase acronyms (e.g., IBM, QA, R&D).
  if (/^[A-Z0-9&.+]{2,}$/.test(clean)) return clean;

  // Capitalize alphabetic runs while preserving separators/digits.
  return clean.replace(/[A-Za-z]+/g, capitalizeAlphaSequence);
}

function normalizeCompanyOrPosition(value) {
  const normalized = normalizeWhitespace(value);
  if (!normalized) return '';
  return normalized.split(' ').map(normalizeToken).join(' ');
}

async function findOwnedEntry(entryId, userId) {
  const entry = await Entries.findById(entryId);
  if (!entry || entry.userId.toString() !== userId) {
    return null;
  }
  return entry;
}

exports.addEntry = async (req, res) => {
  try {
    const { company, position, jobDescription, resume, coverLetter, cvLanguage } = req.body;
    const normalizedCompany = normalizeCompanyOrPosition(company);
    const cleanPosition = normalizeWhitespace(position);
    if (!normalizedCompany || !cleanPosition || !jobDescription || !resume || !coverLetter) {
      return res.status(400).json({ success: false, message: 'All fields are required.' });
    }

    const entry = new Entries({
      userId: req.user.userId,
      company: normalizedCompany,
      position: cleanPosition,
      jobDescription,
      resume,
      coverLetter,
      cvLanguage: sanitizeCvLanguage(cvLanguage)
    });

    await entry.save();
    res.json({ success: true, entry });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error: ' + error.message });
  }
};

exports.getEntries = async (req, res) => {
  try {
    if (req.query.limit !== undefined || req.query.cursor !== undefined || req.query.search !== undefined) {
      const result = await listHistoryPage({
        userId: req.user.userId,
        limit: req.query.limit,
        cursor: req.query.cursor,
        search: req.query.search
      });
      return res.json({ success: true, ...result });
    }
    const entries = await Entries.find({ userId: req.user.userId }).sort({ createdAt: -1 });
    res.json({ success: true, entries });
  } catch (error) {
    if (error.code === 'INVALID_HISTORY_QUERY') {
      return res.status(400).json({ success: false, message: error.message });
    }
    res.status(500).json({ success: false, message: 'Error: ' + error.message });
  }
};

exports.deleteEntry = async (req, res) => {
  try {
    const { id } = req.body;
    const entry = await Entries.findById(id);
    if (!entry || entry.userId.toString() !== req.user.userId) {
      return res.status(403).json({ success: false, message: 'Unauthorized or entry not found' });
    }
    await entry.deleteOne();
    res.json({ success: true, message: 'Entry deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error: ' + error.message });
  }
};

exports.getEntryById = async (req, res) => {
  try {
    const { id } = req.params;
    const entry = await findOwnedEntry(id, req.user.userId);
    if (!entry) {
      return res.status(403).json({ success: false, message: 'Unauthorized or entry not found' });
    }
    res.json({ success: true, entry });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error: ' + error.message });
  }
};

exports.updateEntry = async (req, res) => {
  try {
    const { id, company, position, resume, coverLetter, cvLanguage } = req.body;
    if (!id || !resume || !coverLetter) {
      return res.status(400).json({ success: false, message: 'id, resume and coverLetter are required.' });
    }

    const entry = await findOwnedEntry(id, req.user.userId);
    if (!entry) {
      return res.status(403).json({ success: false, message: 'Unauthorized or entry not found' });
    }

    const validation = validateGenerationResult({
      schemaVersion: '1.0',
      resume,
      coverLetter
    });

    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: 'Updated content does not match expected contract.',
        errors: validation.errors
      });
    }

    entry.resume = validation.data.resume;
    entry.coverLetter = validation.data.coverLetter;
    if (typeof company === 'string' && company.trim()) {
      entry.company = normalizeCompanyOrPosition(company);
    }
    if (typeof position === 'string' && position.trim()) {
      entry.position = normalizeWhitespace(position);
    }
    entry.cvLanguage = sanitizeCvLanguage(cvLanguage || entry.cvLanguage);

    await entry.save();
    res.json({ success: true, entry });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error: ' + error.message });
  }
};
