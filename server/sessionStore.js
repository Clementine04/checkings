const { v4: uuid } = require('uuid');

class SessionStore {
  constructor() {
    this.sessions = new Map();
    this.ttlMs = 1000 * 60 * 60 * 24 * 7; // 7 days
  }

  createSession(userId) {
    const token = uuid();
    this.sessions.set(token, {
      userId,
      createdAt: Date.now()
    });
    return token;
  }

  getSession(token) {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.now() - session.createdAt > this.ttlMs) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  destroySession(token) {
    this.sessions.delete(token);
  }
}

module.exports = new SessionStore();
