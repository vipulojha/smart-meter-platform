import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import User from '../../models/User.js';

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

export async function registerUser() {
  throw new Error('Registration is not implemented in Milestone 5.');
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
