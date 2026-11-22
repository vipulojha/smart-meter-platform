import { Buffer } from 'node:buffer';
import mongoose from 'mongoose';
import User from '../../models/User.js';
import { hashPassword } from '../auth/authService.js';

const VALID_ROLES = new Set(['ADMIN', 'MANAGER', 'ANALYST', 'VIEWER']);
const VALID_STATUSES = new Set(['ACTIVE', 'DISABLED']);
const PASSWORD_MIN_LENGTH = 8;
// bcrypt only uses the first 72 bytes; longer passwords would be silently truncated.
const PASSWORD_MAX_BYTES = 72;
// RFC 5321 limit for a forward path.
const EMAIL_MAX_LENGTH = 254;
// eslint-disable-next-line no-control-regex -- matching control characters is the point.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/** The one password rule every hashing path shares. */
export function assertAcceptablePassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    throw createHttpError(400, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    throw createHttpError(400, `Password must be no more than ${PASSWORD_MAX_BYTES} UTF-8 bytes.`);
  }
}

export async function listUsers() {
  const users = await User.find().sort({ createdAt: -1 }).lean();
  return users.map((user) => serializeUser(user));
}

export async function createUser({ name, email, password, role = 'VIEWER', status = 'ACTIVE' }) {
  const payload = validateCreatePayload({ name, email, password, role, status });
  const existing = await User.findOne({ email: payload.email }).lean();

  if (existing) {
    throw createHttpError(409, 'A user with this email already exists.');
  }

  const passwordHash = await hashPassword(payload.password);
  const user = await User.create({
    name: payload.name,
    email: payload.email,
    passwordHash,
    role: payload.role,
    status: payload.status,
  });

  return serializeUser(user);
}

export async function updateUser({ userId, currentUserId, name, role, status }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw createHttpError(400, 'Invalid user id.');
  }

  const user = await User.findById(userId);
  if (!user) {
    throw createHttpError(404, 'User not found.');
  }

  const updates = validateUpdatePayload({ name, role, status });

  if (userId === currentUserId) {
    if (updates.role && updates.role !== 'ADMIN') {
      throw createHttpError(400, 'Administrators cannot remove their own admin role.');
    }

    if (updates.status && updates.status !== 'ACTIVE') {
      throw createHttpError(400, 'Administrators cannot disable their own account.');
    }
  }

  if (updates.role && user.role === 'ADMIN' && updates.role !== 'ADMIN') {
    await assertAnotherActiveAdmin(user._id);
  }

  if (updates.status && user.role === 'ADMIN' && updates.status !== 'ACTIVE') {
    await assertAnotherActiveAdmin(user._id);
  }

  const removesActiveAdmin = user.role === 'ADMIN' && user.status === 'ACTIVE'
    && ((updates.role && updates.role !== 'ADMIN') || (updates.status && updates.status !== 'ACTIVE'));
  const previous = { role: user.role, status: user.status };

  Object.assign(user, updates);
  await user.save();

  // The pre-check above can race (two admins demoting each other at once), so
  // re-verify after the write and undo it if no active administrator remains.
  if (removesActiveAdmin && (await User.countDocuments({ role: 'ADMIN', status: 'ACTIVE' })) < 1) {
    await User.updateOne({ _id: user._id }, { $set: previous });
    throw createHttpError(400, 'At least one active administrator is required.');
  }

  return serializeUser(user);
}

export async function resetUserPassword({ userId, password }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw createHttpError(400, 'Invalid user id.');
  }

  const normalizedPassword = String(password || '');
  assertAcceptablePassword(normalizedPassword);

  const user = await User.findById(userId).select('+passwordHash +tokenVersion');
  if (!user) {
    throw createHttpError(404, 'User not found.');
  }

  user.passwordHash = await hashPassword(normalizedPassword);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  return serializeUser(user);
}

function validateCreatePayload({ name, email, password, role, status }) {
  const payload = {
    name: normalizeName(name),
    email: normalizeEmail(email),
    password: String(password || ''),
    role: normalizeRole(role),
    status: normalizeStatus(status),
  };

  if (!payload.name) {
    throw createHttpError(400, 'Name is required.');
  }

  if (!payload.email) {
    throw createHttpError(400, 'A valid email is required.');
  }

  assertAcceptablePassword(payload.password);

  return payload;
}

function validateUpdatePayload({ name, role, status }) {
  const updates = {};

  if (name !== undefined) {
    const normalizedName = normalizeName(name);
    if (!normalizedName) {
      throw createHttpError(400, 'Name is required.');
    }
    updates.name = normalizedName;
  }

  if (role !== undefined) {
    updates.role = normalizeRole(role);
  }

  if (status !== undefined) {
    updates.status = normalizeStatus(status);
  }

  if (!Object.keys(updates).length) {
    throw createHttpError(400, 'No user changes provided.');
  }

  return updates;
}

function normalizeName(value) {
  const name = String(value || '').trim();
  if (CONTROL_CHARACTERS.test(name)) {
    throw createHttpError(400, 'Name must not contain control characters.');
  }
  return name.slice(0, 120);
}

function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > EMAIL_MAX_LENGTH || CONTROL_CHARACTERS.test(email)) return '';
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailPattern.test(email) ? email : '';
}

function normalizeRole(value) {
  const role = String(value || '').trim().toUpperCase();
  if (!VALID_ROLES.has(role)) {
    throw createHttpError(400, 'Invalid role.');
  }

  return role;
}

function normalizeStatus(value) {
  const status = String(value || '').trim().toUpperCase();
  if (!VALID_STATUSES.has(status)) {
    throw createHttpError(400, 'Invalid user status.');
  }

  return status;
}

async function assertAnotherActiveAdmin(userId) {
  const activeAdminCount = await User.countDocuments({
    _id: { $ne: userId },
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  if (activeAdminCount < 1) {
    throw createHttpError(400, 'At least one active administrator is required.');
  }
}

function serializeUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
