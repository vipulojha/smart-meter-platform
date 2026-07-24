import { verifyJWT } from '../services/auth/authService.js';
import User from '../models/User.js';

export function createAuthenticateMiddleware(authConfig) {
  return async function authenticate(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

      if (!token) {
        return res.status(401).json({ message: 'Unauthorized.' });
      }

      const decoded = verifyJWT(token, authConfig.jwtSecret);
      const user = await User.findById(decoded.sub).lean();

      if (!user || user.status !== 'ACTIVE') {
        return res.status(401).json({ message: 'Unauthorized.' });
      }

      req.user = {
        id: user._id.toString(),
        email: user.email,
        role: user.role,
        status: user.status,
      };

      return next();
    } catch {
      return res.status(401).json({ message: 'Unauthorized.' });
    }
  };
}
