const sessionStore = require('./sessionStore');
const dataStore = require('./dataStore');
const { sanitizeUser } = require('./authRouter');

const authenticate = async (req, res, next) => {
  try {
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
      return res.status(401).json({ message: 'Unauthorized' });
    }
    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(500).json({ message: 'Internal server error.' });
  }
};

const publicUser = (user) => sanitizeUser(user);

module.exports = { authenticate, publicUser };
