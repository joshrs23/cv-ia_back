const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const RefreshSessions = require('../models/refreshSessions');

const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL || '15m';
const REFRESH_TOKEN_DAYS = Number(process.env.REFRESH_TOKEN_DAYS || 30);
const REFRESH_COOKIE_NAME = process.env.REFRESH_COOKIE_NAME || 'cvia_refresh_token';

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
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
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
  setRefreshCookie
};
