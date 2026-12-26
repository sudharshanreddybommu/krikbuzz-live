import jwt from 'jsonwebtoken';

export function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export function signToken(user, config) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function createAuthMiddleware(config, store) {
  async function extractUser(req) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (!token) return null;
    const payload = jwt.verify(token, config.jwtSecret);
    const dbUser = await store.findUserById(payload.sub);
    if (dbUser) return sanitizeUser(dbUser);
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
  }

  async function requireAuth(req, res, next) {
    try {
      const user = await extractUser(req);
      if (!user) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      req.user = user;
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired bearer token' });
    }
  }

  async function optionalAuth(req, _res, next) {
    try {
      req.user = await extractUser(req);
    } catch {
      req.user = null;
    }
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin role required' });
    }
    next();
  }

  return { requireAuth, optionalAuth, requireAdmin };
}
