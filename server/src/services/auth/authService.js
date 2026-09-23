import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import User from '../../models/User.js';
import { createUser } from '../users/userManagementService.js';

export async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

export function generateJWT(user, jwtSecret, jwtExpiresIn) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
    },
    jwtSecret,
    {
      expiresIn: jwtExpiresIn,
    },
  );
}

export function verifyJWT(token, jwtSecret) {
  return jwt.verify(token, jwtSecret);
}

export async function registerUser({ name, email, password } = {}) {
  if ([name, email, password].some((value) => typeof value !== 'string')) {
    throw createHttpError(400, 'Name, email and password are required.');
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw createHttpError(400, 'Password must be no more than 72 UTF-8 bytes.');
  }
  try {
    return await createUser({ name, email, password, role: 'VIEWER', status: 'ACTIVE' });
  } catch (error) {
    if (error.code === 11000) {
      throw createHttpError(409, 'A user with this email already exists.');
    }
    throw error;
  }
}

export async function loginUser({ email, password }, { jwtSecret, jwtExpiresIn }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');

  if (!user) {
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

  if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
    throw createHttpError(400, 'Password must be at least 8 characters.');
  }

  const hashedToken = crypto.createHash('sha256').update(token.trim()).digest('hex');
  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+resetPasswordToken +resetPasswordExpires');

  if (!user) {
    throw createHttpError(400, 'Invalid or expired password reset token.');
  }

  user.passwordHash = await hashPassword(newPassword);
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
