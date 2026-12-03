import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import User from '../../models/User.js';
import { assertAcceptablePassword, createUser } from '../users/userManagementService.js';
import { DEFAULT_REGISTRATION_ROLE, permissionsForRole } from '../../config/permissions.js';

export async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

// Tokens are only ever HS256; verification refuses every other algorithm
// (none, HS384/HS512, and asymmetric ones that enable algorithm confusion).
const JWT_ALGORITHM = 'HS256';

export function generateJWT(user, jwtSecret, jwtExpiresIn) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
    },
    jwtSecret,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: jwtExpiresIn,
    },
  );
}

export function verifyJWT(token, jwtSecret) {
  return jwt.verify(token, jwtSecret, { algorithms: [JWT_ALGORITHM] });
}

// Compared against when the email is unknown, so a failed login always costs one
// bcrypt comparison and response time does not reveal whether an account exists.
let dummyPasswordHash;
function getDummyPasswordHash() {
  dummyPasswordHash ??= hashPassword(crypto.randomBytes(32).toString('hex'));
  return dummyPasswordHash;
}

export async function registerUser({ name, email, password } = {}) {
  if ([name, email, password].some((value) => typeof value !== 'string')) {
    throw createHttpError(400, 'Name, email and password are required.');
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw createHttpError(400, 'Password must be no more than 72 UTF-8 bytes.');
  }
  try {
    return await createUser({ name, email, password, role: DEFAULT_REGISTRATION_ROLE, status: 'ACTIVE' });
  } catch (error) {
    if (error.code === 11000) {
      throw createHttpError(409, 'A user with this email already exists.');
    }
    throw error;
  }
}

export async function loginUser({ email, password }, { jwtSecret, jwtExpiresIn }) {
  if (typeof email !== 'string' || typeof password !== 'string') {
    throw createHttpError(400, 'Email and password are required.');
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash +tokenVersion');

  if (!user) {
    await verifyPassword(password, await getDummyPasswordHash());
    return { user: null, token: null };
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash);

  if (!passwordMatches || user.status !== 'ACTIVE') {
    return { user: null, token: null };
  }

  const token = generateJWT(user, jwtSecret, jwtExpiresIn);
  const safeUser = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    permissions: permissionsForRole(user.role),
  };

  return { user: safeUser, token };
}

export async function requestPasswordReset(identifier) {
  if (!identifier || typeof identifier !== 'string') {
    throw createHttpError(400, 'Valid email or username is required.');
  }

  const normalized = identifier.trim().toLowerCase();
  const user = await User.findOne({ email: normalized });

  const safeResult = {
    success: true,
    message: 'If an account exists for this address, password reset instructions have been generated.',
  };

  if (!user || user.status !== 'ACTIVE') {
    return safeResult;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

  user.resetPasswordToken = hashedToken;
  user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
  await user.save();

  return {
    ...safeResult,
    _rawToken: rawToken,
    _recipientEmail: user.email,
  };
}

export async function resetPasswordWithToken({ token, newPassword }) {
  if (!token || typeof token !== 'string') {
    throw createHttpError(400, 'Reset token is required.');
  }

  assertAcceptablePassword(newPassword);

  const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');
  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+resetPasswordToken +resetPasswordExpires +tokenVersion');

  if (!user) {
    throw createHttpError(400, 'Invalid or expired password reset token.');
  }

  user.passwordHash = await hashPassword(newPassword);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  return {
    success: true,
    message: 'Password has been successfully reset. You may now sign in.',
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
