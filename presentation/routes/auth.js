const express = require('express');
const {
  hashPassword,
  verifyPassword,
} = require('../../infrastructure/security/credentials');
const {
  signToken,
  signRefreshToken,
  verifyRefreshToken,
  hashToken,
  DEFAULT_TTL,
  DEFAULT_REFRESH_TTL,
} = require('../../infrastructure/security/tokens');
const RefreshTokenRepositorySQL = require('../../infrastructure/repositories/RefreshTokenRepositorySQL');
const { crearAutenticacion } = require('../middlewares/auth');
const { validarClienteCrear } = require('../dtos/ClienteDTO');

const REFRESH_COOKIE_NAME = 'refreshToken';

const normalizar = (data) => ({
  ...data,
  nombre: typeof data?.nombre === 'string' ? data.nombre.trim() : data?.nombre,
  email:
    typeof data?.email === 'string'
      ? data.email.trim().toLowerCase()
      : data?.email,
  telefono:
    typeof data?.telefono === 'string' ? data.telefono.trim() : data?.telefono,
  direccion:
    typeof data?.direccion === 'string'
      ? data.direccion.trim()
      : data?.direccion,
});

const safeUser = (user) => ({
  id: user.id,
  nombre: `${user.firstName} ${user.lastName}`.trim(),
  email: user.email,
  role: user.role,
});

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.COOKIE_SECURE === 'true',
  sameSite: process.env.COOKIE_SAMESITE || 'lax',
  path: '/api/auth',
  maxAge: DEFAULT_REFRESH_TTL * 1000,
});

function crearRouterAuth({
  usuarios,
  refreshTokens,
  secret,
  refreshSecret,
} = {}) {
  const router = express.Router();
  const attempts = new Map();
  const model = () =>
    usuarios || require('../../infrastructure/models').Usuario;
  const getRefreshRepo = () => {
    if (refreshTokens) return refreshTokens;
    if (usuarios) return null;
    const { RefreshToken } = require('../../infrastructure/models');
    return new RefreshTokenRepositorySQL(RefreshToken);
  };
  const accessSecret = () =>
    secret === undefined ? process.env.AUTH_SECRET : secret;
  const currentRefreshSecret = () =>
    refreshSecret === undefined
      ? process.env.JWT_REFRESH_SECRET || accessSecret()
      : refreshSecret;

  const autenticarLocal = crearAutenticacion({ usuarios, secret });

  const emitirSesion = async (res, user, { familyId } = {}) => {
    const token = signToken(user.id, {
      role: user.role,
      secret: accessSecret(),
    });
    const repo = getRefreshRepo();
    if (repo) {
      const refresh = signRefreshToken(user.id, {
        familyId,
        secret: currentRefreshSecret(),
      });
      await repo.create({
        userId: user.id,
        tokenHash: refresh.tokenHash,
        familyId: refresh.familyId,
        expiresAt: refresh.expiresAt,
      });
      res.cookie(REFRESH_COOKIE_NAME, refresh.token, cookieOptions());
    }
    return {
      token,
      tipo: 'Bearer',
      expiraEn: DEFAULT_TTL,
      usuario: safeUser(user),
    };
  };

  const limit = (req, res, next) => {
    const now = Date.now();
    for (const [key, entry] of attempts) {
      if (entry.until <= now) attempts.delete(key);
    }
    const key = req.ip || 'local';
    const entry = attempts.get(key) || {
      count: 0,
      until: now + 15 * 60 * 1000,
    };
    if (entry.count >= 30) {
      res.set(
        'Retry-After',
        String(Math.max(1, Math.ceil((entry.until - now) / 1000))),
      );
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Demasiados intentos; intenta más tarde',
          details: [],
        },
      });
    }
    if (attempts.size >= 10000 && !attempts.has(key)) {
      attempts.delete(attempts.keys().next().value);
    }
    entry.count++;
    attempts.set(key, entry);
    return next();
  };

  router.post('/registro', limit, async (req, res, next) => {
    try {
      const data = normalizar(req.body);
      const errores = validarClienteCrear(data);
      if (
        typeof data.password !== 'string' ||
        data.password.length < 10 ||
        data.password.length > 256
      ) {
        errores.push({
          campo: 'password',
          mensaje: 'La contraseña debe tener entre 10 y 256 caracteres',
        });
      }
      if (errores.length) {
        return res.status(422).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Datos de registro inválidos',
            details: errores,
          },
        });
      }
      const parts = data.nombre.split(/\s+/);
      const usuario = await model().create({
        firstName: parts.shift(),
        lastName: parts.join(' '),
        email: data.email,
        telefono: data.telefono,
        direccion: data.direccion,
        passwordHash: await hashPassword(data.password),
        role: 'customer',
      });
      const payload = await emitirSesion(res, usuario);
      return res.status(201).json(payload);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/login', limit, async (req, res, next) => {
    try {
      const email =
        typeof req.body?.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : '';
      const password = req.body?.password;
      if (
        !email ||
        email.length > 120 ||
        typeof password !== 'string' ||
        password.length > 256
      ) {
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Credenciales inválidas',
            details: [],
          },
        });
      }
      const usuario = await model().findOne({ where: { email } });
      const valid = await verifyPassword(password, usuario?.passwordHash);
      if (!valid || !usuario) {
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Credenciales inválidas',
            details: [],
          },
        });
      }
      const payload = await emitirSesion(res, usuario);
      return res.json(payload);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/refresh', limit, async (req, res, next) => {
    try {
      const rawToken =
        req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
      if (typeof rawToken !== 'string' || !rawToken) {
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Refresh token requerido',
            details: [],
          },
        });
      }

      const claims = verifyRefreshToken(rawToken, {
        secret: currentRefreshSecret(),
      });
      if (!claims) {
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Refresh token inválido o expirado',
            details: [],
          },
        });
      }

      const repo = getRefreshRepo();
      if (!repo) {
        return res.status(503).json({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Repositorio de sesiones no disponible',
            details: [],
          },
        });
      }

      const tokenHash = hashToken(rawToken);
      const stored = await repo.findByTokenHash(tokenHash);
      if (!stored) {
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Refresh token inválido o revocado',
            details: [],
          },
        });
      }

      if (stored.revokedAt) {
        await repo.revokeFamily(stored.familyId);
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
        return res.status(401).json({
          error: {
            code: 'TOKEN_REUSE_DETECTED',
            message: 'Reutilización de token detectada; sesión revocada',
            details: [],
          },
        });
      }

      if (new Date(stored.expiresAt).getTime() <= Date.now()) {
        await repo.revokeByTokenHash(tokenHash);
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Refresh token expirado',
            details: [],
          },
        });
      }

      const usuario = await model().findByPk(stored.userId);
      if (!usuario) {
        await repo.revokeFamily(stored.familyId);
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Usuario no encontrado',
            details: [],
          },
        });
      }

      const nuevoRefresh = signRefreshToken(usuario.id, {
        familyId: stored.familyId,
        secret: currentRefreshSecret(),
      });
      await repo.markRotated(tokenHash, nuevoRefresh.tokenHash);
      await repo.create({
        userId: usuario.id,
        tokenHash: nuevoRefresh.tokenHash,
        familyId: nuevoRefresh.familyId,
        expiresAt: nuevoRefresh.expiresAt,
      });

      res.cookie(REFRESH_COOKIE_NAME, nuevoRefresh.token, cookieOptions());
      return res.json({
        token: signToken(usuario.id, {
          role: usuario.role,
          secret: accessSecret(),
        }),
        tipo: 'Bearer',
        expiraEn: DEFAULT_TTL,
        usuario: safeUser(usuario),
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const rawToken =
        req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
      const repo = getRefreshRepo();
      if (repo && typeof rawToken === 'string' && rawToken) {
        await repo.revokeByTokenHash(hashToken(rawToken));
      }
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
      return res.status(204).send();
    } catch (error) {
      return next(error);
    }
  });

  router.get('/perfil', autenticarLocal, async (req, res, next) => {
    try {
      const usuario = await model().findByPk(req.usuario.id);
      if (!usuario) {
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Usuario no encontrado',
            details: [],
          },
        });
      }
      return res.json({ usuario: safeUser(usuario) });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { crearRouterAuth, REFRESH_COOKIE_NAME };
