const express = require('express');
const bcrypt = require('bcrypt');
const { v4: uuid } = require('uuid');
const dataStore = require('./dataStore');
const sessionStore = require('./sessionStore');

const router = express.Router();
const SALT_ROUNDS = 10;

const sanitizeUser = (user) => ({
  id: user.id,
  username: user.username,
  stats: user.stats,
  createdAt: user.createdAt
});

router.post('/signup', async (req, res) => {
  try {
    const { username, password } = req.body ?? {};
    if (!username || !password) {
      return res
        .status(400)
        .json({ message: 'Username and password are required.' });
    }

    const existing = await dataStore.getUserByUsername(username);
    if (existing) {
      return res.status(409).json({ message: 'Username already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = {
      id: uuid(),
      username,
      passwordHash,
      stats: { wins: 0, losses: 0, draws: 0 },
      createdAt: new Date().toISOString()
    };
    try {
      await dataStore.addUser(user);
    } catch (error) {
      if (error.code === 'DUPLICATE_USERNAME') {
        return res.status(409).json({ message: 'Username already exists.' });
      }
      throw error;
    }

    const token = sessionStore.createSession(user.id);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (error) {
    console.error('Signup error:', error);
    return res.status(500).json({ message: 'Internal server error.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body ?? {};
    if (!username || !password) {
      return res
        .status(400)
        .json({ message: 'Username and password are required.' });
    }

    const user = await dataStore.getUserByUsername(username);
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: 'Invalid credentials.' });
    }

    const token = sessionStore.createSession(user.id);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({ message: 'Internal server error.' });
  }
});

router.post('/logout', (req, res) => {
  const authHeader = req.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : null;
  if (token) {
    sessionStore.destroySession(token);
  }
  return res.json({ message: 'Logged out' });
});

router.get('/me', async (req, res) => {
  const authHeader = req.get('authorization') ?? '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : null;
  const session = sessionStore.getSession(token);
  if (!session) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
  const user = await dataStore.getUserById(session.userId);
  if (!user) {
    sessionStore.destroySession(token);
    return res.status(404).json({ message: 'User not found' });
  }
  return res.json({ user: sanitizeUser(user) });
});

module.exports = { router, sanitizeUser };
