import { loginUser } from '../../services/auth/authService.js';

function createAuthPayload(user, token) {
  return {
    user,
    token,
  };
}

export function createAuthController(authConfig) {
  return {
    async login(req, res, next) {
      try {
        const { email, password } = req.body ?? {};

        if (!email || !password) {
          return res.status(400).json({
            message: 'Email and password are required.',
          });
        }

        const result = await loginUser({ email, password }, authConfig);

        if (!result.user || !result.token) {
          return res.status(401).json({
            message: 'Invalid email or password.',
          });
        }

        return res.status(200).json(createAuthPayload(result.user, result.token));
      } catch (error) {
        return next(error);
      }
    },

    async me(req, res, next) {
      try {
        if (!req.user) {
          return res.status(401).json({ message: 'Unauthorized.' });
        }

        return res.status(200).json({
          user: {
            id: req.user.id,
            email: req.user.email,
            role: req.user.role,
            status: req.user.status,
          },
        });
      } catch (error) {
        return next(error);
      }
    },

    async logout(_req, res) {
      return res.status(200).json({ message: 'Logged out.' });
    },
  };
}
