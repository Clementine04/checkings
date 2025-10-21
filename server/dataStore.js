const { connect, getCollection } = require('./db');

const clone = (value) => JSON.parse(JSON.stringify(value));

const normalizeUser = (doc) => {
  if (!doc) return null;
  const { _id, usernameLower, ...rest } = doc;
  return { id: _id, ...rest };
};

const normalizeMatch = (doc) => {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return { id: rest.id ?? _id, ...rest };
};

class DataStore {
  constructor() {
    this.users = null;
    this.matches = null;
    this.ready = this.init();
  }

  async init() {
    await connect();
    this.users = await getCollection('users');
    this.matches = await getCollection('matches');
    await Promise.all([
      this.users.createIndex({ usernameLower: 1 }, { unique: true }),
      this.users.createIndex({ createdAt: -1 }),
      this.matches.createIndex({ finishedAt: -1 }),
      this.matches.createIndex({ code: 1 }, { unique: true })
    ]);
  }

  async getUserByUsername(username) {
    await this.ready;
    if (!username) return null;
    const doc = await this.users.findOne({
      usernameLower: username.toLowerCase()
    });
    return normalizeUser(doc);
  }

  async getUserById(id) {
    await this.ready;
    if (!id) return null;
    const doc = await this.users.findOne({ _id: id });
    return normalizeUser(doc);
  }

  async addUser(user) {
    await this.ready;
    const payload = {
      ...clone(user),
      _id: user.id,
      usernameLower: user.username.toLowerCase()
    };
    try {
      await this.users.insertOne(payload);
      return normalizeUser(payload);
    } catch (error) {
      if (error?.code === 11000) {
        const duplicateError = new Error('Username already exists.');
        duplicateError.code = 'DUPLICATE_USERNAME';
        throw duplicateError;
      }
      throw error;
    }
  }

  async updateUser(updatedUser) {
    await this.ready;
    const payload = {
      ...clone(updatedUser),
      usernameLower: updatedUser.username.toLowerCase()
    };
    await this.users.updateOne(
      { _id: updatedUser.id },
      { $set: payload },
      { upsert: false }
    );
    return this.getUserById(updatedUser.id);
  }

  async recordMatch(matchSummary) {
    await this.ready;
    const payload = {
      ...clone(matchSummary),
      _id: matchSummary.id
    };
    await this.matches.updateOne(
      { _id: matchSummary.id },
      { $set: payload },
      { upsert: true }
    );
    return normalizeMatch(payload);
  }

  async getLeaderboard(limit = 10) {
    await this.ready;
    const cursor = this.users.find(
      {},
      {
        projection: {
          username: 1,
          stats: 1
        }
      }
    );
    const docs = await cursor.toArray();
    const ranked = docs
      .map((doc) => {
        const stats = doc.stats ?? { wins: 0, losses: 0, draws: 0 };
        const wins = stats.wins ?? 0;
        const losses = stats.losses ?? 0;
        const draws = stats.draws ?? 0;
        return {
          username: doc.username,
          wins,
          losses,
          draws,
          score: wins * 3 + draws - losses
        };
      })
      .sort((a, b) => {
        if (b.score === a.score) {
          return b.wins - a.wins;
        }
        return b.score - a.score;
      });
    return ranked.slice(0, limit);
  }

  async getAllMatches() {
    await this.ready;
    const cursor = this.matches
      .find(
        {},
        {
          sort: { finishedAt: -1, createdAt: -1 }
        }
      )
      .limit(200);
    const docs = await cursor.toArray();
    return docs.map(normalizeMatch);
  }
}

module.exports = new DataStore();
