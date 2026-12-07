const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const RefreshSessions = require('../models/refreshSessions');
const db = require('../models/db');

const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL || '15m';
const REFRESH_TOKEN_DAYS = Number(process.env.REFRESH_TOKEN_DAYS || 30);
const REFRESH_COOKIE_NAME = process.env.REFRESH_COOKIE_NAME || '__session';

function normalizeClientType(value) {
  return value === 'mobile' ? 'mobile' : 'web';
}

function getClientType(req) {
  return normalizeClientType(req.body?.clientType || req.header('x-client-type'));
}

function parseCookies(req) {
  const cookieHeader = req.headers.cookie || '';
  return cookieHeader.split(';').reduce((acc, part) => {
    const [rawKey, ...rawValue] = part.trim().split('=');
    if (!rawKey) return acc;
    acc[rawKey] = decodeURIComponent(rawValue.join('=') || '');
    return acc;
  }, {});
}

function getRefreshTokenFromRequest(req) {
  const cookies = parseCookies(req);
  return cookies[REFRESH_COOKIE_NAME] || req.body?.refreshToken || '';
}

function hashRefreshToken(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function generateRefreshToken() {
  return crypto.randomBytes(48).toString('hex');
}

function createAccessToken(user) {
  return jwt.sign(
    { userId: String(user._id), type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

function getRefreshExpiresAt() {
  const now = Date.now();
  return new Date(now + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
}

async function createRefreshSession({ userId, refreshToken, clientType, userAgent, ipAddress }) {
  const expiresAt = getRefreshExpiresAt();
  const tokenHash = hashRefreshToken(refreshToken);
  const session = await RefreshSessions.create({
    userId,
    tokenHash,
    clientType,
    userAgent: String(userAgent || ''),
    ipAddress: String(ipAddress || ''),
    expiresAt
  });
  return { session, expiresAt, tokenHash };
}

function getCookieOptions() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
    path: '/'
  };
}

function setRefreshCookie(res, refreshToken) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, getCookieOptions());
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    ...getCookieOptions(),
    maxAge: undefined
  });
}

async function revokeRefreshSession(session, replacedByTokenHash = '') {
  if (!session || session.revokedAt) return;
  session.revokedAt = new Date();
  if (replacedByTokenHash) session.replacedByTokenHash = replacedByTokenHash;
  await session.save();
}

async function rotateRefreshSession(session, refreshToken, nextRefreshToken, clientType, userAgent, ipAddress) {
  const prefix = process.env.FIRESTORE_COLLECTION_PREFIX || '';
  const collection = db.collection(`${prefix}refresh_sessions`);
  const oldRef = collection.doc(String(session._id));
  const newRef = collection.doc(crypto.randomBytes(12).toString('hex'));
  const nextTokenHash = hashRefreshToken(nextRefreshToken);
  const now = new Date();
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(oldRef);
    if (!snapshot.exists) return false;
    const previous = snapshot.data();
    const expiresAt = previous.expiresAt?.toDate();
    if (previous.tokenHash !== hashRefreshToken(refreshToken) || previous.revokedAt || !expiresAt || expiresAt <= now) {
      return false;
    }
    transaction.update(oldRef, { revokedAt: now, replacedByTokenHash: nextTokenHash, updatedAt: now });
    transaction.create(newRef, {
      userId: String(session.userId),
      tokenHash: nextTokenHash,
      clientType,
      userAgent: String(userAgent || ''),
      ipAddress: String(ipAddress || ''),
      expiresAt: getRefreshExpiresAt(),
      revokedAt: null,
      replacedByTokenHash: '',
      createdAt: now,
      updatedAt: now
    });
    return true;
  });
}

async function findActiveRefreshSession(rawRefreshToken) {
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const session = await RefreshSessions.findOne({
    tokenHash,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  });
  return { session, tokenHash };
}

async function findRefreshSessionByHash(tokenHash) {
  return RefreshSessions.findOne({ tokenHash });
}

module.exports = {
  ACCESS_TOKEN_TTL,
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  createAccessToken,
  createRefreshSession,
  findActiveRefreshSession,
  findRefreshSessionByHash,
  generateRefreshToken,
  getClientType,
  getRefreshTokenFromRequest,
  hashRefreshToken,
  normalizeClientType,
  revokeRefreshSession,
  rotateRefreshSession,
  setRefreshCookie
};
