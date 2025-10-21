const { MongoClient } = require('mongodb');

const getUri = () =>
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/checkers';

const getDbName = () => process.env.MONGODB_DB || 'checkers';

let client;
let db;
let connectPromise;

const connect = async () => {
  if (db) return db;
  if (!connectPromise) {
    const uri = getUri();
    client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 10000
    });
    connectPromise = client.connect().then(() => {
      db = client.db(getDbName());
      return db;
    });
  }
  await connectPromise;
  return db;
};

const getCollection = async (name) => {
  const database = await connect();
  return database.collection(name);
};

const disconnect = async () => {
  if (client) {
    await client.close();
    client = undefined;
    db = undefined;
    connectPromise = undefined;
  }
};

module.exports = {
  connect,
  getCollection,
  disconnect
};
