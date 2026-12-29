const { ObjectId, Long } = require('mongodb');
const { ApiError, noSession } = require('./errors');

/** The same collections the Spring Boot server uses. */
const NAMES = {
  users: 'users',
  otps: 'otps',
  accounts: 'bank_accounts',
  budgets: 'category_budgets',
  debts: 'debt_records',
  goals: 'savings_goals',
  moves: 'budget_moves',
  shopping: 'shopping_items',
  transactions: 'ledger_transactions',
  transfers: 'account_transfers',
};

const col = (db, name) => db.collection(NAMES[name]);

/** `_id` is stored as an ObjectId, while userId, accountId and the like are stored as strings. */
const toId = (id) => (/^[0-9a-f]{24}$/i.test(id) ? new ObjectId(id) : id);

/** Matches one document, and only if it is this user's. */
const owned = (id, userId) => ({ _id: toId(id), userId });

/** Money is stored as 64-bit integers; a plain number past 2^31 would be stored as a double. */
const long = (number) => Long.fromNumber(number);

/** Stores a new document, leaving out empty fields, and returns it with its id. */
async function insert(db, name, fields) {
  const document = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
  const { insertedId } = await col(db, name).insertOne(document);
  return { ...fields, _id: insertedId };
}

const findUser = (db, id) => col(db, 'users').findOne({ _id: toId(id) });

/** A token for a deleted user must not leave records behind. */
async function requireUser(db, id) {
  const user = await findUser(db, id);
  if (!user) throw noSession();
  return user;
}

const listMine = (db, name, userId, sort = { createdAt: 1, _id: 1 }) =>
  col(db, name).find({ userId }).sort(sort).toArray();

async function checkLimit(db, name, userId, max, code, message) {
  if ((await col(db, name).countDocuments({ userId })) >= max) throw new ApiError(409, code, message);
}

async function removeMine(db, name, id, userId, code, message) {
  const { deletedCount } = await col(db, name).deleteOne(owned(id, userId));
  if (deletedCount === 0) throw new ApiError(404, code, message);
}

const exists = async (db, name, filter) => (await col(db, name).countDocuments(filter, { limit: 1 })) > 0;

/** In the background: a database that is away only delays the indexes. */
async function ensureIndexes(db) {
  const byCreation = { userId: 1, createdAt: 1 };
  const indexes = [
    ['users', { email: 1 }, { unique: true }],
    ['otps', { email: 1, purpose: 1 }, { unique: true }],
    ['otps', { expiresAt: 1 }, { expireAfterSeconds: 0 }],
    ['accounts', byCreation],
    ['budgets', byCreation],
    ['debts', byCreation],
    ['goals', byCreation],
    ['moves', byCreation],
    ['shopping', byCreation],
    ['transfers', byCreation],
    ['transactions', { userId: 1, date: -1 }],
  ];
  for (const [name, keys, options] of indexes) {
    try {
      await col(db, name).createIndex(keys, options);
    } catch (error) {
      console.warn(`Could not create an index on ${NAMES[name]}: ${error.message}`);
    }
  }
}

module.exports = {
  col, toId, owned, long, insert, findUser, requireUser, listMine, checkLimit, removeMine, exists, ensureIndexes,
};
