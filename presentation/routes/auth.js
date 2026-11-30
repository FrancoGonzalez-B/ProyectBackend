const express = require('express');
const { Op } = require('sequelize');
const {
  hashPassword,
  verifyPassword,
} = require('../../infrastructure/security/credentials');
const passwordResetMailer = require('../../infrastructure/email/passwordResetMailer');
const {
  signToken,
  signRefreshToken,
  verifyRefreshToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
  hashToken,
  DEFAULT_TTL,
  DEFAULT_REFRESH_TTL,
} = require('../../infrastructure/security/tokens');
const RefreshTokenRepositorySQL = require('../../infrastructure/repositories/RefreshTokenRepositorySQL');
const { crearAutenticacion } = require('../middlewares/auth');
const { validarClienteCrear } = require('../dtos/ClienteDTO');

const REFRESH_COOKIE_NAME = 'refreshToken';
const MIN_PASSWORD_LENGTH = 12;

const recoveryErrorCode = (error) =>
  typeof error?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(error.code)
    ? error.code
    : 'RESET_REQUEST_FAILED';

const logRecoveryFailure = (message, error) =>
  console.error(message, { code: recoveryErrorCode(error) });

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
  path: '/auth',
  maxAge: DEFAULT_REFRESH_TTL * 1000,
});

function crearRouterAuth({
  usuarios,
  refreshTokens,
  resetTokens,
  secret,
  refreshSecret,
  resetSecret,
  database,
  resetMailer = passwordResetMailer,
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
  const getResetModel = () => {
    if (resetTokens) return resetTokens;
    if (usuarios) return null;
    return require('../../infrastructure/models').PasswordResetToken;
  };
  const getDatabase = (resetModel) =>
    database ||
    resetModel?.sequelize ||
    model().sequelize ||
    require('../../infrastructure/database');
  const shouldExposeResetToken = () =>
    ['development', 'test'].includes(process.env.NODE_ENV) &&
    process.env.EXPOSE_RESET_TOKEN === 'true';
  const accessSecret = () =>
    secret === undefined ? process.env.AUTH_SECRET : secret;
  const currentRefreshSecret = () =>
    refreshSecret === undefined
      ? process.env.JWT_REFRESH_SECRET || accessSecret()
      : refreshSecret;
  const currentResetSecret = () =>
    resetSecret === undefined
      ? process.env.JWT_RESET_SECRET || accessSecret()
      : resetSecret;

  const autenticarLocal = crearAutenticacion({ usuarios, secret });

  const emitirSesion = async (res, user, { familyId } = {}) => {
    const token = signToken(user.id, {
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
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
        data.password.length < MIN_PASSWORD_LENGTH ||
        data.password.length > 256
      ) {
        errores.push({
          campo: 'password',
          mensaje: `La contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y 256 caracteres`,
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
        tokenVersion: 0,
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
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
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
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
        return res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Refresh token inválido o revocado',
            details: [],
          },
        });
      }

      if (
        Number(stored.userId) !== claims.sub ||
        stored.familyId !== claims.fid
      ) {
        await repo.revokeFamily(stored.familyId);
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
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
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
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
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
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
        res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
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
      const databaseManager = getDatabase();
      const sequelize = databaseManager?.sequelize || databaseManager;

      if (!sequelize || typeof sequelize.transaction !== 'function') {
        throw new Error(
          'No se pudo obtener la conexión para rotar el refresh token',
        );
      }

      const rotationSucceeded = await sequelize.transaction(
        async (transaction) => {
          const affectedRows = await repo.markRotated(
            tokenHash,
            nuevoRefresh.tokenHash,
            new Date(),
            transaction,
          );

          if (affectedRows !== 1) return false;

          await repo.create(
            {
              userId: usuario.id,
              tokenHash: nuevoRefresh.tokenHash,
              familyId: nuevoRefresh.familyId,
              expiresAt: nuevoRefresh.expiresAt,
            },
            transaction,
          );

          return true;
        },
      );

      if (!rotationSucceeded) {
        res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions());
        return res.status(401).json({
          error: {
            code: 'TOKEN_ALREADY_ROTATED',
            message: 'Refresh token inválido o ya utilizado',
            details: [],
          },
        });
      }

      res.cookie(REFRESH_COOKIE_NAME, nuevoRefresh.token, cookieOptions());
      return res.json({
        token: signToken(usuario.id, {
          role: usuario.role,
          tokenVersion: usuario.tokenVersion ?? 0,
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
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });
      return res.status(204).send();
    } catch (error) {
      return next(error);
    }
  });

  router.post('/recuperar', limit, async (req, res, next) => {
    try {
      const email =
        typeof req.body?.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : '';
      const genericResponse = {
        mensaje:
          'Si el correo está registrado, se han enviado instrucciones para restablecer la contraseña',
      };
      if (!email || email.length > 120) {
        return res.json(genericResponse);
      }

      let usuario;
      try {
        usuario = await model().findOne({ where: { email } });
      } catch (error) {
        logRecoveryFailure('Password reset request failed', error);
        return res.json(genericResponse);
      }
      if (!usuario) {
        return res.json(genericResponse);
      }

      let resetPayload;
      try {
        const resetModel = getResetModel();
        resetPayload = signPasswordResetToken(usuario.id, {
          secret: currentResetSecret(),
        });
        if (resetModel) {
          const transactionManager = getDatabase(resetModel);
          await transactionManager.transaction(async (transaction) => {
            if (typeof resetModel.update === 'function') {
              await resetModel.update(
                { usedAt: new Date() },
                {
                  where: { userId: usuario.id, usedAt: null },
                  transaction,
                },
              );
            }
            await resetModel.create(
              {
                userId: usuario.id,
                tokenHash: resetPayload.tokenHash,
                jti: resetPayload.jti,
                expiresAt: resetPayload.expiresAt,
                usedAt: null,
              },
              { transaction },
            );
          });
        }
      } catch (error) {
        logRecoveryFailure('Password reset request failed', error);
        return res.json(genericResponse);
      }

      const responseBody = { ...genericResponse };
      if (shouldExposeResetToken()) {
        responseBody.resetToken = resetPayload.token;
        responseBody.expiraEn = resetPayload.expiraEn;
      } else {
        try {
          await resetMailer.sendPasswordResetEmail({
            to: usuario.email,
            token: resetPayload.token,
          });
        } catch (error) {
          logRecoveryFailure('Password reset email delivery failed', error);
        }
      }
      return res.json(responseBody);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/restablecer', limit, async (req, res, next) => {
    try {
      const rawToken = req.body?.token;
      const nuevaPassword = req.body?.password ?? req.body?.nuevaPassword;

      if (typeof rawToken !== 'string' || !rawToken) {
        return res.status(400).json({
          error: {
            code: 'INVALID_RESET_TOKEN',
            message: 'Token de recuperación inválido o expirado',
            details: [],
          },
        });
      }

      if (
        typeof nuevaPassword !== 'string' ||
        nuevaPassword.length < MIN_PASSWORD_LENGTH ||
        nuevaPassword.length > 256
      ) {
        return res.status(422).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: `La nueva contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y 256 caracteres`,
            details: [
              {
                campo: 'password',
                mensaje: `La contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y 256 caracteres`,
              },
            ],
          },
        });
      }

      const claims = verifyPasswordResetToken(rawToken, {
        secret: currentResetSecret(),
      });
      if (!claims) {
        return res.status(400).json({
          error: {
            code: 'INVALID_RESET_TOKEN',
            message: 'Token de recuperación inválido o expirado',
            details: [],
          },
        });
      }

      const resetModel = getResetModel();
      if (!resetModel || typeof resetModel.update !== 'function') {
        return res.status(400).json({
          error: {
            code: 'INVALID_RESET_TOKEN',
            message: 'Token de recuperación no reconocido',
            details: [],
          },
        });
      }

      const tokenHash = hashToken(rawToken);
      const transactionManager = getDatabase(resetModel);
      const result = await transactionManager.transaction(
        async (transaction) => {
          const storedReset = await resetModel.findOne({
            where: { tokenHash },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (
            !storedReset ||
            storedReset.jti !== claims.jti ||
            Number(storedReset.userId) !== claims.sub
          ) {
            return { statusCode: 400, code: 'INVALID_RESET_TOKEN' };
          }
          if (storedReset.usedAt) {
            return { statusCode: 409, code: 'TOKEN_ALREADY_USED' };
          }
          const now = new Date();
          const storedExpiry = new Date(storedReset.expiresAt).getTime();
          if (!Number.isFinite(storedExpiry) || storedExpiry <= now.getTime()) {
            return { statusCode: 400, code: 'INVALID_RESET_TOKEN' };
          }

          const usuario = await model().findByPk(claims.sub, {
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (!usuario) {
            return { statusCode: 400, code: 'INVALID_RESET_TOKEN' };
          }

          const samePassword = await verifyPassword(
            nuevaPassword,
            usuario.passwordHash,
          );
          if (samePassword) {
            return { statusCode: 422, code: 'PASSWORD_REUSE' };
          }

          const updateResult = await resetModel.update(
            { usedAt: now },
            {
              where: {
                tokenHash,
                jti: claims.jti,
                userId: claims.sub,
                usedAt: null,
                expiresAt: { [Op.gt]: now },
              },
              transaction,
            },
          );
          const affected = Array.isArray(updateResult)
            ? updateResult[0]
            : updateResult;
          if (!Number.isInteger(affected)) {
            throw new Error('No se pudo confirmar el consumo del token');
          }
          if (affected !== 1) {
            return { statusCode: 409, code: 'TOKEN_ALREADY_USED' };
          }

          const nextVersion = (usuario.tokenVersion ?? 0) + 1;
          await usuario.update(
            {
              passwordHash: await hashPassword(nuevaPassword),
              tokenVersion: nextVersion,
            },
            { transaction },
          );

          const refreshRepo = getRefreshRepo();
          if (
            refreshRepo &&
            typeof refreshRepo.revokeAllForUser === 'function'
          ) {
            await refreshRepo.revokeAllForUser(usuario.id, now, transaction);
          }
          return { statusCode: 200 };
        },
      );

      if (result.statusCode !== 200) {
        if (result.code === 'TOKEN_ALREADY_USED') {
          return res.status(409).json({
            error: {
              code: 'TOKEN_ALREADY_USED',
              message: 'Este token de recuperación ya fue utilizado',
              details: [],
            },
          });
        }
        if (result.code === 'PASSWORD_REUSE') {
          return res.status(422).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'La nueva contraseña no puede ser igual a la anterior',
              details: [
                {
                  campo: 'password',
                  mensaje: 'Debe elegir una contraseña distinta a la actual',
                },
              ],
            },
          });
        }
        return res.status(400).json({
          error: {
            code: 'INVALID_RESET_TOKEN',
            message: 'Token de recuperación inválido, expirado o no reconocido',
            details: [],
          },
        });
      }
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/auth' });

      return res.json({
        mensaje:
          'Contraseña restablecida correctamente; inicia sesión nuevamente',
      });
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

module.exports = {
  crearRouterAuth,
  REFRESH_COOKIE_NAME,
  MIN_PASSWORD_LENGTH,
};
