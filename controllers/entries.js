const Entries = require('../models/entries');
const Users = require('../models/users');

exports.addEntry = async (req, res) => {
  try {
    const { company, position, jobDescription, resume, coverLetter } = req.body;
    if (!company || !position || !jobDescription || !resume || !coverLetter) {
      return res.status(400).json({ success: false, message: 'All fields are required.' });
    }

    const entry = new Entries({
      userId: req.user.userId,
      company,
      position,
      jobDescription,
      resume,
      coverLetter
    });

    await entry.save();
    res.json({ success: true, entry });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error: ' + error.message });
  }
};

exports.getEntries = async (req, res) => {
  try {
    const entries = await Entries.find({ userId: req.user.userId });
    res.json({ success: true, entries });
  } catch (error) {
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
