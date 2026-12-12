import jwt from 'jsonwebtoken';
import { Account } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET;
const EXPIRES_IN = process.env.LOGIN_TOKEN_EXPIRES_IN || '8h';

export function createLoginToken(account) {
  const token = jwt.sign(
    { cloudName: account.cloudName, tokenVersion: account.tokenVersion },
    JWT_SECRET,
    { expiresIn: EXPIRES_IN },
  );
  const { exp } = jwt.decode(token);
  return { token, expiresAt: new Date(exp * 1000) };
}

export async function requireLogin(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in' });

  let data;
  try {
    data = jwt.verify(token, JWT_SECRET);
  } catch (error) {
    const message = error.name === 'TokenExpiredError'
      ? 'Your session has expired, please log in again'
      : 'Invalid login token';
    return res.status(401).json({ error: message });
  }

  const account = await Account.findOne({ cloudName: data.cloudName });
  if (!account || account.tokenVersion !== data.tokenVersion) {
    return res.status(401).json({ error: 'You have been logged out, please log in again' });
  }

  req.account = account;
  req.cloudName = account.cloudName;
  next();
}