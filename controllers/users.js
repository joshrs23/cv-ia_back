const jwt = require('jsonwebtoken');
const Users = require('../models/users');
const authenticate = require('../middlewares/authenticate');

exports.register = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ success: false, message: 'All fields required' });

    const existingUser = await Users.findOne({ email });
    if (existingUser) return res.json({ success: false, message: 'Email already registered' });

    const user = new Users({ name, email, password });
    await user.save();

    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET);
    res.json({ success: true, token, user: { id: user._id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error: ' + err.message });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, message: 'Email and password are required' });

    const user = await Users.findOne({ email }).select('+password');
    if (!user || !user.active) return res.json({ success: false, message: 'Invalid credentials or inactive account' });

    const match = await user.comparePassword(password);
    if (!match) return res.json({ success: false, message: 'Incorrect password' });

    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET);
    res.json({ success: true, token, user: { id: user._id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error: ' + err.message });
  }
};

exports.getProfile = [authenticate, async (req, res) => {
  try {
    const user = await Users.findById(req.user.userId).select('-password');
    if (!user) return res.json({ success: false, message: 'User not found' });
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error: ' + err.message });
  }
}];

exports.updateProfile = [authenticate, async (req, res) => {
  try {
    const update = req.body;
    await Users.findByIdAndUpdate(req.user.userId, update);
    res.json({ success: true, message: 'Profile updated' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error: ' + err.message });
  }
}];