export function authorize(allowedRoles = []) {
  return function authorizeRole(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized.' });
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden.' });
    }

    return next();
  };
}
