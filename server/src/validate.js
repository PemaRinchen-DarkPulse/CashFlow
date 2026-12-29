const { ApiError, invalid } = require('./errors');

const badBody = () => invalid('invalid_body', 'Send a JSON body');
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/**
 * Reads the named fields of a JSON body. Each comes out as its type or null, and anything else is
 * refused here, so an object such as {"$ne": null} can never reach a database query.
 */
function readBody(req, shape) {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badBody();

  const fields = {};
  for (const [name, type] of Object.entries(shape)) {
    const value = body[name];
    if (value === undefined || value === null) {
      fields[name] = null;
    } else if (type === 'boolean') {
      if (typeof value !== 'boolean') throw badBody();
      fields[name] = value;
    } else if (type === 'string') {
      if (typeof value === 'object') throw badBody();
      fields[name] = String(value);
    } else if (typeof value === 'number') {
      fields[name] = value;
    } else if (typeof value === 'string' && (value.trim() === '' || NUMBER.test(value.trim()))) {
      fields[name] = value.trim() === '' ? null : Number(value);
    } else {
      throw badBody();
    }
  }
  return fields;
}

/** The largest amount the app's form can hold: 12 characters, two of them decimals. */
const MAX_AMOUNT = 999999999.99;

/** Nu. to whole minor units (1 Nu. = 100), or null when it has more than two decimals. */
function toMinor(amount) {
  const minor = Math.round(amount * 100);
  return minor / 100 === amount ? minor : null;
}

const fromMinor = (minor) => minor / 100;

function checkedMinor(amount, code) {
  if (amount > MAX_AMOUNT) throw invalid(code, 'Enter an amount up to 999,999,999.99');
  const minor = toMinor(amount);
  if (minor === null) throw invalid(code, 'Use at most two decimal places');
  return minor;
}

/** Above zero. */
function totalMinor(amount) {
  if (amount === null || !(amount > 0)) throw invalid('invalid_total', 'Enter an amount above 0');
  return checkedMinor(amount, 'invalid_total');
}

/** Zero or more. */
function paidMinor(amount) {
  if (amount < 0) throw invalid('invalid_paid', 'The paid amount cannot be below 0');
  return checkedMinor(amount, 'invalid_paid');
}

const exceeded = () => new ApiError(409, 'paid_exceeds_total', 'That is more than the total');

/**
 * Adds whichever of a goal's or debt's amounts were sent to an update. When only one was sent, the
 * query also requires the stored other one to agree with it, so the check and the write are one step
 * and two requests cannot slip past each other.
 */
function changeAmounts(total, paid, set, filter, toLong) {
  const newTotal = total === null ? null : totalMinor(total);
  const newPaid = paid === null ? null : paidMinor(paid);
  if (newTotal !== null) set.totalMinor = toLong(newTotal);
  if (newPaid !== null) set.paidMinor = toLong(newPaid);

  if (newTotal !== null && newPaid !== null) {
    if (newPaid > newTotal) throw exceeded();
  } else if (newTotal !== null) {
    filter.paidMinor = { $lte: newTotal };
  } else if (newPaid !== null) {
    filter.totalMinor = { $gte: newPaid };
  }
}

/** Trimmed, required, and no longer than `max`. */
function requiredText(value, max, code, message) {
  const text = (value ?? '').trim();
  if (!text || text.length > max) throw invalid(code, message);
  return text;
}

const blankToNull = (value) => (value === null || !value.trim() ? null : value.trim());

/** A real calendar day as "YYYY-MM-DD", so 30 February is refused. */
function isDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

module.exports = {
  readBody,
  MAX_AMOUNT,
  toMinor,
  fromMinor,
  totalMinor,
  changeAmounts,
  exceeded,
  requiredText,
  blankToNull,
  isDay,
};
