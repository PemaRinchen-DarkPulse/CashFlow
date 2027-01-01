/** End to end against a throwaway MongoDB. Email is captured, and photos go to a stand-in on this machine. */
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createServer } = require('../src/server');
const { createPhotoStorage } = require('../src/storage');

const SECRET = 'test-secret-that-is-at-least-32-bytes-long';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');
const mails = [];
const stored = [];

let mongo;
let s3;
let server;
let base;
let db;
let client;

async function listen(handler) {
  const listening = http.createServer(handler);
  await new Promise((done) => listening.listen(0, '127.0.0.1', done));
  return listening;
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  s3 = await listen((req, res) => {
    req.resume().on('end', () => {
      stored.push(`${req.method} ${req.url.split('?')[0]}`);
      res.writeHead(req.method === 'DELETE' ? 204 : 200).end();
    });
  });
  const env = {
    MONGO_URI: `${mongo.getUri()}cashflow-test`,
    JWT_SECRET: SECRET,
    FILEBASE_ACCESS_KEY: 'key',
    FILEBASE_SECRET_KEY: 'secret',
    FILEBASE_BUCKET: 'bucket',
    FILEBASE_ENDPOINT: `http://127.0.0.1:${s3.address().port}`,
  };
  const built = createServer(env, {
    mailer: { sendCode: async (purpose, email, name, code) => mails.push({ purpose, email, name, code }) },
  });
  ({ db, client } = built);
  await built.ensureIndexes(db);
  server = await listen(built.app);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.closeAllConnections();
  server?.close();
  s3?.closeAllConnections();
  s3?.close();
  await client?.close();
  await mongo?.stop();
});

async function call(method, path, { token, body, raw, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...((body !== undefined || raw !== undefined) && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

/** Asserts the status and error code of a refusal. */
async function refused(promise, status, code) {
  const response = await promise;
  assert.deepEqual([response.status, response.body?.error], [status, code], JSON.stringify(response.body));
}

/** A user put straight into the database, with a session for them. */
async function makeUser(email, extra = {}) {
  const { insertedId } = await db.collection('users').insertOne({
    name: 'Pat Dorji', email, createdAt: new Date('2026-01-01T00:00:00Z'), ...extra,
  });
  const id = insertedId.toString();
  const token = jwt.sign({ sub: id, kind: 'session' }, SECRET, { expiresIn: 600 });
  return { id, email, token };
}

const thisMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

describe('sessions', () => {
  test('health is public, everything else needs a good token', async () => {
    assert.equal((await call('GET', '/')).status, 200);
    await refused(call('GET', '/api/accounts'), 401, 'no_session');
    await refused(call('GET', '/nowhere'), 401, 'no_session');
    await refused(call('GET', '/api/auth/me', { token: 'junk' }), 401, 'invalid_session');
    const { id } = await makeUser('kinds@example.com');
    const pass = jwt.sign({ sub: id, kind: 'password_reset' }, SECRET, { expiresIn: 600 });
    await refused(call('GET', '/api/auth/me', { token: pass }), 401, 'invalid_session');
  });

  test('warming up needs no token', async () => {
    const warm = await call('GET', '/warm');
    assert.equal(warm.status, 200);
    assert.deepEqual(warm.body, { ok: true });
  });

  test('sign up with an emailed code', async () => {
    const start = await call('POST', '/api/auth/register/start', {
      body: { name: ' Pat ', email: ' New@Example.com ' },
    });
    assert.equal(start.status, 201);
    assert.equal(start.body.expiresInSec, 600);
    const { code, email, name } = mails.at(-1);
    assert.deepEqual([email, name], ['new@example.com', 'Pat']);

    const wrong = code === '000000' ? '111111' : '000000';
    await refused(call('POST', '/api/auth/register/verify', { body: { email, code: wrong } }), 400, 'bad_code');
    const verified = await call('POST', '/api/auth/register/verify', { body: { email, code } });
    const done = await call('POST', '/api/auth/register/complete', {
      body: { otpToken: verified.body.otpToken, pin: '482193' },
    });
    assert.equal(done.status, 201);
    assert.equal(done.body.user.pinIsDefault, false);
    assert.equal(done.body.user.pinHash, undefined);
    assert.equal((await call('GET', '/api/auth/me', { token: done.body.token })).body.user.name, 'Pat');
    await refused(call('POST', '/api/auth/register/start', { body: { name: 'Pat', email } }), 409, 'email_taken');
  });

  test('a reset code changes the PIN once', async () => {
    const { email } = await makeUser('reset@example.com');
    await refused(call('POST', '/api/auth/password/start', { body: { name: 'Sam', email } }), 404, 'no_account');
    await call('POST', '/api/auth/password/start', { body: { name: ' pat   dorji ', email } });
    const verified = await call('POST', '/api/auth/password/verify', { body: { email, code: mails.at(-1).code } });
    const change = { resetToken: verified.body.resetToken, pin: '135790' };
    assert.equal((await call('POST', '/api/auth/password/complete', { body: change })).status, 200);
    await refused(call('POST', '/api/auth/password/complete', { body: change }), 400, 'invalid_reset_token');
    assert.equal((await call('POST', '/api/auth/login', { body: { email, pin: '135790' } })).status, 200);
  });

  test('login with the default PIN, an old slow hash, and a lockout', async () => {
    const fresh = await makeUser('fresh@example.com');
    const login = await call('POST', '/api/auth/login', { body: { email: fresh.email, pin: '000000' } });
    assert.equal(login.body.user.pinIsDefault, true);

    // As Java's encoder writes it ($2a$), at the older cost.
    const hash = (await bcrypt.hash('482193', 12)).replace('$2b$', '$2a$');
    const old = await makeUser('slow@example.com', { pinHash: hash });
    assert.equal((await call('POST', '/api/auth/login', { body: { email: old.email, pin: '482193' } })).status, 200);
    const after = await db.collection('users').findOne({ email: old.email });
    assert.match(after.pinHash, /^\$2[ab]\$10\$/);

    for (let i = 0; i < 5; i += 1) {
      await refused(call('POST', '/api/auth/login', { body: { email: old.email, pin: '999999' } }),
        401, 'bad_credentials');
    }
    await refused(call('POST', '/api/auth/login', { body: { email: old.email, pin: '482193' } }), 429, 'rate_limited');
  });

  test('changing the PIN needs the current one', async () => {
    const { token } = await makeUser('change@example.com');
    const change = (currentPin, newPin) => call('POST', '/api/auth/pin/change', { token, body: { currentPin, newPin } });
    await refused(change('111111', '135790'), 403, 'wrong_pin');
    await refused(change('000000', '000000'), 400, 'same_pin');
    assert.equal((await change('000000', '135790')).status, 200);
  });

  test('query objects and broken bodies are refused', async () => {
    await refused(call('POST', '/api/auth/register/verify', { body: { email: { $ne: null }, code: '123456' } }),
      400, 'invalid_body');
    await refused(call('POST', '/api/auth/password/start', { raw: 'not json' }), 400, 'invalid_body');
    await refused(call('POST', '/api/auth/password/start'), 400, 'invalid_body');
  });
});

describe('money', () => {
  let user;
  let other;
  let account;
  let second;
  let budget;

  before(async () => {
    user = await makeUser('money@example.com');
    other = await makeUser('other@example.com');
  });

  const send = (method, path, body, token = user.token) => call(method, path, { token, body });
  const balances = async () => (await send('GET', '/api/accounts')).body.accounts.map((a) => a.balance);

  test('accounts and budgets are checked, stored in minor units, and private', async () => {
    account = (await send('POST', '/api/accounts', { name: '  Druk PNB ', purpose: 'Daily', balance: 1500.35 }))
      .body.account;
    assert.equal(account.name, 'Druk PNB');
    assert.equal(account.balance, 1500.35);
    second = (await send('POST', '/api/accounts', { name: 'BOB', purpose: 'Savings', balance: '999999999.99' }))
      .body.account;
    for (const balance of [-1, 1000000000, 1.234]) {
      await refused(send('POST', '/api/accounts', { name: 'A', purpose: 'B', balance }), 400, 'invalid_balance');
    }
    await refused(call('POST', '/api/accounts', { token: user.token, raw: '{"name":"A","purpose":"B","balance":1E999999999}' }),
      400, 'invalid_balance');
    const raw = await db.collection('bank_accounts').findOne({ userId: user.id }, { promoteLongs: false });
    assert.equal(raw.balanceMinor._bsontype, 'Long');
    assert.equal(raw.balanceMinor.toNumber(), 150035);

    budget = (await send('POST', '/api/budgets', { name: 'Food', limit: 1000, icon: 'restaurant', color: '#E8589A' }))
      .body.budget;
    const changed = await send('PATCH', `/api/budgets/${budget.id}`, { limit: 1200.5 });
    assert.deepEqual([changed.body.budget.limit, changed.body.budget.name], [1200.5, 'Food']);
    await refused(send('PATCH', `/api/budgets/${budget.id}`, {}), 400, 'nothing_to_change');
    await refused(send('PATCH', '/api/budgets/not-an-id', { limit: 1 }), 404, 'budget_not_found');
    await refused(send('DELETE', `/api/budgets/${budget.id}`, undefined, other.token), 404, 'budget_not_found');
  });

  test('transactions move balances and clear the cache', async () => {
    const first = await send('GET', '/api/accounts');
    assert.equal((await send('GET', '/api/accounts')).headers.get('x-cache'), 'HIT');
    assert.equal(first.body.accounts[0].balance, 1500.35);

    const spent = await send('POST', '/api/transactions', {
      type: 'expense', title: ' Lunch ', amount: 100.35, category: '', date: `${thisMonth()}-05`,
      budgetId: budget.id, accountId: account.id,
    });
    assert.equal(spent.status, 201);
    assert.equal(spent.body.transaction.category, '');
    const next = await send('GET', '/api/accounts');
    assert.equal(next.headers.get('x-cache'), null);
    assert.equal(next.body.accounts[0].balance, 1400);

    const id = spent.body.transaction.id;
    await refused(send('PATCH', `/api/transactions/${id}`, { type: 'income' }), 400, 'invalid_category');
    await refused(send('PATCH', `/api/transactions/${id}`, { date: '2026-02-30' }), 400, 'invalid_date');
    await refused(send('POST', '/api/transactions', {
      type: 'expense', title: 'A', amount: 1, date: '2026-12-18', accountId: account.id,
    }, other.token), 400, 'account_not_found');
    const cleared = await send('PATCH', `/api/transactions/${id}`, { accountId: '' });
    assert.equal(cleared.body.transaction.accountId, null);
    await send('PATCH', `/api/transactions/${id}`, { accountId: account.id });
    assert.equal((await send('GET', '/api/transactions')).body.transactions.length, 1);
    assert.equal((await send('GET', '/api/transactions', undefined, other.token)).body.transactions.length, 0);
  });

  test('debt repayments come out of an account and survive deleting the debt', async () => {
    const debt = (await send('POST', '/api/debts', { direction: 'owe', name: 'Dorji', total: 500, note: '  ' }))
      .body.debt;
    assert.equal(debt.note, null);
    const paid = await send('PATCH', `/api/debts/${debt.id}`, { paid: 200, accountId: account.id });
    assert.equal(paid.body.debt.paid, 200);
    await send('PATCH', `/api/debts/${debt.id}`, { paid: 200, accountId: account.id });
    assert.equal((await balances())[0], 1200);
    await refused(send('PATCH', `/api/debts/${debt.id}`, { paid: 501 }), 409, 'paid_exceeds_total');
    await refused(send('PATCH', `/api/debts/${debt.id}`, { total: 100 }), 409, 'paid_exceeds_total');
    await refused(send('PATCH', `/api/debts/${debt.id}`, { paid: 1 }, other.token), 404, 'debt_not_found');
    assert.equal((await send('DELETE', `/api/debts/${debt.id}`)).status, 204);
    assert.equal((await balances())[0], 1200);
  });

  test('a debt paid from a budget is an expense there, counted once', async () => {
    const start = (await balances())[0];
    const debt = (await send('POST', '/api/debts', { direction: 'owe', name: 'Sonam', total: 500 })).body.debt;
    const body = { paid: 200, accountId: account.id, budgetId: budget.id, date: `${thisMonth()}-06` };
    const spentOnDebt = async () => (await send('GET', '/api/transactions')).body.transactions
      .filter((t) => t.title === 'Paid Sonam');
    const paid = async () => (await send('GET', '/api/debts')).body.debts.find((d) => d.id === debt.id).paid;

    assert.equal((await send('PATCH', `/api/debts/${debt.id}`, body)).status, 200);
    await send('PATCH', `/api/debts/${debt.id}`, body);
    const [expense, ...rest] = await spentOnDebt();
    assert.deepEqual([expense.amount, expense.budgetId, expense.date, rest.length], [200, budget.id, body.date, 0]);
    assert.equal((await balances())[0], start - 200);
    await refused(send('PATCH', `/api/debts/${debt.id}`, { paid: 300, budgetId: 'not-an-id' }), 400, 'budget_not_found');
    const small = (await send('POST', '/api/budgets', { name: 'Personal saving', limit: 100, icon: 'wallet', color: '#E8589A' }))
      .body.budget;
    await refused(send('PATCH', `/api/debts/${debt.id}`, { paid: 301, budgetId: small.id, date: body.date }),
      409, 'not_enough_left');
    assert.equal(await paid(), 200);
    await send('DELETE', `/api/budgets/${small.id}`);
    await refused(send('PATCH', `/api/transactions/${expense.id}`, { amount: 10 }), 400, 'debt_payment');
    assert.equal((await send('PATCH', `/api/transactions/${expense.id}`, { amount: 200 })).status, 200);

    await send('DELETE', `/api/transactions/${expense.id}`);
    assert.deepEqual([await paid(), (await balances())[0]], [0, start]);

    await send('PATCH', `/api/debts/${debt.id}`, body);
    await send('DELETE', `/api/debts/${debt.id}`);
    assert.equal((await balances())[0], start - 200);
    await send('DELETE', `/api/transactions/${(await spentOnDebt())[0].id}`);
    assert.equal((await balances())[0], start);
  });

  test('transfers and moves', async () => {
    const before = await balances();
    const transfer = await send('POST', '/api/transfers', {
      fromAccountId: account.id, toAccountId: second.id, amount: 0.01, budgetId: budget.id,
    });
    assert.equal(transfer.status, 201);
    assert.equal((await balances())[0], before[0] - 0.01);
    await send('DELETE', `/api/transfers/${transfer.body.transfer.id}`);
    assert.deepEqual(await balances(), before);

    const goal = (await send('POST', '/api/goals', { name: 'Phone', total: 300, due: '' })).body.goal;
    assert.equal(goal.due, null);
    const month = thisMonth();
    const move = (amount, extra) => send('POST', '/api/moves', {
      fromBudgetId: budget.id, fromMonth: month, toMonth: month, amount, ...extra,
    });
    // 1200.50 limit less 100.35 spent leaves 1100.15.
    await refused(move(1100.16, { toGoalId: goal.id }), 409, 'not_enough_left');
    await refused(move(301, { toGoalId: goal.id }), 409, 'paid_exceeds_total');
    await refused(move(1, {}), 400, 'invalid_destination');
    await refused(move(1, { toGoalId: goal.id, fromAccountId: account.id }), 400, 'invalid_accounts');
    const moved = await move(300, { toGoalId: goal.id });
    assert.equal(moved.status, 201);
    assert.equal(moved.body.move.toBudgetId, null);
    assert.equal((await send('GET', '/api/goals')).body.goals[0].paid, 300);
    await send('DELETE', `/api/moves/${moved.body.move.id}`);
    assert.equal((await send('GET', '/api/goals')).body.goals[0].paid, 0);
  });
});

describe('shopping list', () => {
  test('items are added, ticked, cleared, and private', async () => {
    const mine = await makeUser('shopper@example.com');
    const other = await makeUser('nosy@example.com');
    const as = (user, method, path, body) => call(method, path, { token: user.token, body });
    const names = async (user) => (await as(user, 'GET', '/api/shopping')).body.items.filter((i) => !i.cleared).map((i) => i.name);

    const rice = (await as(mine, 'POST', '/api/shopping', { name: ' Rice ' })).body.item;
    assert.deepEqual([rice.name, rice.done], ['Rice', false]);
    const soap = (await as(mine, 'POST', '/api/shopping', { name: 'Soap', quantity: ' 2 packets ' })).body.item;
    assert.deepEqual([rice.quantity, soap.quantity], [null, '2 packets']);
    await refused(as(mine, 'POST', '/api/shopping', { name: 'Oil', quantity: 'x'.repeat(21) }), 400, 'invalid_quantity');
    await refused(as(mine, 'POST', '/api/shopping', { name: '  ' }), 400, 'invalid_name');

    const bank = (await as(mine, 'POST', '/api/accounts', { name: 'BOB', purpose: 'Daily', balance: 500 })).body.account;
    const food = (await as(mine, 'POST', '/api/budgets', {
      name: 'Food', limit: 300, icon: 'cart', color: '#112233',
    })).body.budget;
    await refused(as(other, 'DELETE', `/api/shopping/${rice.id}`), 404, 'item_not_found');
    assert.deepEqual(await names(other), []);
    const paid = { price: 45.5, accountId: bank.id, budgetId: food.id, date: '2026-12-29' };
    const pay = (user, body) => as(user, 'POST', `/api/shopping/${rice.id}/payment`, body);
    const balance = async () => (await as(mine, 'GET', '/api/accounts')).body.accounts[0].balance;
    const expenses = async () => (await as(mine, 'GET', '/api/transactions')).body.transactions;

    await refused(pay(mine, { ...paid, accountId: '' }), 400, 'account_required');
    await refused(pay(mine, { ...paid, budgetId: '' }), 400, 'budget_required');
    await refused(pay(mine, { ...paid, price: 0 }), 400, 'invalid_total');
    await refused(pay(other, paid), 400, 'account_not_found');
    assert.deepEqual(await expenses(), []);

    const bought = (await pay(mine, paid)).body.item;
    assert.deepEqual([bought.done, bought.price], [true, 45.5]);
    await refused(pay(mine, paid), 404, 'item_not_found');
    assert.equal(await balance(), 454.5);
    let [expense] = await expenses();
    assert.deepEqual([expense.title, expense.budgetId, expense.accountId], ['Rice', food.id, bank.id]);

    // Undone here, or deleted among the transactions, the item is to be bought again.
    assert.equal((await as(mine, 'DELETE', `/api/shopping/${rice.id}/payment`)).status, 204);
    assert.equal(await balance(), 500);
    await pay(mine, paid);
    [expense] = await expenses();
    await as(mine, 'DELETE', `/api/transactions/${expense.id}`);
    assert.equal((await as(mine, 'GET', '/api/shopping')).body.items[0].done, false);
    await pay(mine, paid);

    await as(other, 'DELETE', '/api/shopping/done');
    assert.deepEqual(await names(mine), ['Rice', 'Soap']);
    assert.equal((await as(mine, 'DELETE', '/api/shopping/done')).status, 204);
    assert.deepEqual(await names(mine), ['Soap']);
    // Cleared, but what was paid is still there to add up.
    const [kept] = (await as(mine, 'GET', '/api/shopping')).body.items;
    assert.deepEqual([kept.name, kept.price, kept.cleared], ['Rice', 45.5, true]);
    assert.equal(await balance(), 454.5);
    assert.equal((await as(mine, 'DELETE', `/api/shopping/${soap.id}`)).status, 204);
    assert.deepEqual(await names(mine), []);
  });
});

describe('photos', () => {
  test('uploads replace the old picture, and only small JPEGs are accepted', async () => {
    const { token } = await makeUser('photo@example.com');
    const upload = (path, image) => call('POST', path, { token, body: { image } });

    const first = await upload('/api/me/photos/avatar', JPEG);
    assert.match(first.body.user.avatar, /\/bucket\/profile\/.+\/avatar\/.+\.jpg\?.*X-Amz-Signature=/);
    stored.length = 0;
    await upload('/api/me/photos/avatar', JPEG);
    assert.deepEqual(stored.map((r) => r.split(' ')[0]), ['PUT', 'DELETE']);

    await refused(upload('/api/me/photos/avatar', 'bm90IGEgcGhvdG8='), 400, 'invalid_image');
    await refused(upload('/api/me/photos/avatar', 'A'.repeat(2 * 1024 * 1024 * 2)), 400, 'image_too_large');
    await refused(upload('/api/me/photos/banner', JPEG), 404, 'not_found');
    // A real photo is far bigger than Express's default body limit.
    const big = Buffer.alloc(1_500_000, 1);
    big.set([0xff, 0xd8, 0xff]);
    assert.equal((await upload('/api/me/photos/cover', big.toString('base64'))).status, 200);

    const goal = (await call('POST', '/api/goals', { token, body: { name: 'Phone', total: 1 } })).body.goal;
    const pictured = await upload(`/api/goals/${goal.id}/photo`, JPEG);
    assert.match(pictured.body.goal.photo, /\/goal\//);
    stored.length = 0;
    assert.equal((await call('DELETE', `/api/goals/${goal.id}/photo`, { token })).status, 204);
    assert.equal(stored.length, 1);
    await refused(upload('/api/goals/000000000000000000000000/photo', JPEG), 404, 'goal_not_found');
  });

  test('without settings, uploads are refused and there are no links', async () => {
    const storage = createPhotoStorage({});
    await assert.rejects(storage.upload('7', 'avatar', Buffer.from([1])), { code: 'storage_unconfigured' });
    assert.equal(await storage.signedUrl({ key: 'k' }), null);
  });
});

test('the server recovers once the database comes back', async () => {
  // A port that is free now and used by the database a moment later.
  const probe = await listen(() => {});
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));

  const built = createServer({
    MONGO_URI: `mongodb://127.0.0.1:${port}/x?serverSelectionTimeoutMS=1000`, JWT_SECRET: SECRET,
  });
  const running = await listen(built.app);
  const login = () => fetch(`http://127.0.0.1:${running.address().port}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a@b.co', pin: '123456' }),
  });
  let late;
  try {
    assert.equal((await login()).status, 503);
    late = await MongoMemoryServer.create({ instance: { port } });
    assert.equal((await login()).status, 401);
  } finally {
    running.closeAllConnections();
    running.close();
    await built.client.close();
    await late?.stop();
  }
});

test('an unreachable database is reported cleanly', async () => {
  const built = createServer({
    MONGO_URI: 'mongodb://127.0.0.1:1/x?serverSelectionTimeoutMS=500', JWT_SECRET: SECRET,
  });
  const down = await listen(built.app);
  try {
    const response = await fetch(`http://127.0.0.1:${down.address().port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.co', pin: '123456' }),
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'db_unavailable');
  } finally {
    down.closeAllConnections();
    down.close();
    await built.client.close();
  }
});
