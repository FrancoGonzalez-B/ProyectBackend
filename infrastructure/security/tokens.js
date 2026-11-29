const { createHash, randomBytes, randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');

const DEFAULT_ACCESS_TTL = Number(process.env.JWT_ACCESS_TTL) || 900;
const DEFAULT_TTL = DEFAULT_ACCESS_TTL;
const DEFAULT_REFRESH_TTL = Number(process.env.JWT_REFRESH_TTL) || 604800;

function validarSecreto(secret, nombre = 'AUTH_SECRET') {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error(
      `Configura ${nombre} con un secreto aleatorio de al menos 32 bytes`,
    );
  }
  return secret;
}

function validarConfiguracionAuth(
  secret = process.env.AUTH_SECRET,
  refreshSecret = process.env.JWT_REFRESH_SECRET,
  resetSecret = process.env.JWT_RESET_SECRET,
) {
  validarSecreto(secret, 'AUTH_SECRET');
  if (refreshSecret !== undefined) {
    validarSecreto(refreshSecret, 'JWT_REFRESH_SECRET');
  }
  if (resetSecret !== undefined) {
    validarSecreto(resetSecret, 'JWT_RESET_SECRET');
  }
  return secret;
}

function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function signToken(
  userId,
  {
    role = 'customer',
    tokenVersion = 0,
    secret = process.env.AUTH_SECRET,
    now = Date.now(),
    ttl = DEFAULT_ACCESS_TTL,
  } = {},
) {
  validarSecreto(secret, 'AUTH_SECRET');
  if (
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    !Number.isSafeInteger(tokenVersion) ||
    tokenVersion < 0 ||
    !Number.isInteger(ttl) ||
    ttl < 1 ||
    ttl > 86400
  ) {
    throw new Error('Parámetros de token inválidos');
  }
  const iat = Math.floor(now / 1000);
  return jwt.sign(
    {
      sub: userId,
      role,
      tokenVersion,
      typ: 'access',
      iat,
      exp: iat + ttl,
      jti: randomBytes(16).toString('hex'),
    },
    secret,
    { algorithm: 'HS256' },
  );
}

function verifyToken(
  token,
  { secret = process.env.AUTH_SECRET, now = Date.now() } = {},
) {
  validarSecreto(secret, 'AUTH_SECRET');
  if (typeof token !== 'string' || token.length > 4096) return null;
  try {
    const seconds = Math.floor(now / 1000);
    const data = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: seconds,
    });
    if (
      !data ||
      typeof data !== 'object' ||
      data.typ !== 'access' ||
      !Number.isSafeInteger(data.sub) ||
      data.sub <= 0 ||
      !Number.isSafeInteger(data.tokenVersion) ||
      data.tokenVersion < 0 ||
      !Number.isSafeInteger(data.iat) ||
      !Number.isSafeInteger(data.exp) ||
      data.exp <= seconds ||
      data.iat > seconds + 30 ||
      data.exp <= data.iat ||
      data.exp - data.iat > 86400
    ) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function signRefreshToken(
  userId,
  {
    familyId = randomUUID(),
    secret = process.env.JWT_REFRESH_SECRET || process.env.AUTH_SECRET,
    now = Date.now(),
    ttl = DEFAULT_REFRESH_TTL,
  } = {},
) {
  validarSecreto(secret, 'JWT_REFRESH_SECRET');
  if (
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    !Number.isInteger(ttl) ||
    ttl < 60 ||
    ttl > 30 * 86400
  ) {
    throw new Error('Parámetros de refresh token inválidos');
  }
  const iat = Math.floor(now / 1000);
  const exp = iat + ttl;
  const token = jwt.sign(
    {
      sub: userId,
      fid: familyId,
      typ: 'refresh',
      iat,
      exp,
      jti: randomBytes(16).toString('hex'),
    },
    secret,
    { algorithm: 'HS256' },
  );
  return {
    token,
    tokenHash: hashToken(token),
    familyId,
    expiresAt: new Date(exp * 1000),
  };
}

function verifyRefreshToken(
  token,
  {
    secret = process.env.JWT_REFRESH_SECRET || process.env.AUTH_SECRET,
    now = Date.now(),
  } = {},
) {
  validarSecreto(secret, 'JWT_REFRESH_SECRET');
  if (typeof token !== 'string' || token.length > 4096) return null;
  try {
    const seconds = Math.floor(now / 1000);
    const data = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: seconds,
    });
    if (
      !data ||
      typeof data !== 'object' ||
      data.typ !== 'refresh' ||
      !Number.isSafeInteger(data.sub) ||
      data.sub <= 0 ||
      typeof data.fid !== 'string' ||
      !data.fid ||
      !Number.isSafeInteger(data.iat) ||
      !Number.isSafeInteger(data.exp) ||
      data.exp <= seconds
    ) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

module.exports = {
  DEFAULT_TTL,
  DEFAULT_ACCESS_TTL,
  DEFAULT_REFRESH_TTL,
  validarConfiguracionAuth,
  hashToken,
  signToken,
  verifyToken,
  signRefreshToken,
  verifyRefreshToken,
};


const DEFAULT_RESET_TTL = 900;

function signPasswordResetToken(
  userId,
  { secret = process.env.JWT_RESET_SECRET || process.env.AUTH_SECRET, ttl = DEFAULT_RESET_TTL, now } = {},
) {
  validarConfiguracionAuth(secret);
  const sub = Number(userId);
  if (!Number.isSafeInteger(sub) || sub <= 0) {
    throw new Error('Identificador de usuario inválido para recuperación');
  }
  const seconds =
    now === undefined
      ? Math.floor(Date.now() / 1000)
      : Math.floor(Number(now) / 1000);
  const numericTtl = Number(ttl);
  if (
    !Number.isSafeInteger(numericTtl) ||
    numericTtl < 30 ||
    numericTtl > DEFAULT_RESET_TTL
  ) {
    throw new Error('TTL de recuperación inválido');
  }
  const expiresIn = numericTtl;
  const jti = randomBytes(16).toString('hex');
  const token = jwt.sign(
    {
      sub,
      typ: 'password_reset',
      jti,
      iat: seconds,
    },
    secret,
    {
      algorithm: 'HS256',
      expiresIn,
    },
  );
  return {
    token,
    jti,
    tokenHash: hashToken(token),
    expiresAt: new Date((seconds + expiresIn) * 1000),
    expiraEn: expiresIn,
  };
}

function verifyPasswordResetToken(
  token,
  { secret = process.env.JWT_RESET_SECRET || process.env.AUTH_SECRET, now } = {},
) {
  if (typeof token !== 'string' || !token) return null;
  try {
    validarConfiguracionAuth(secret);
    const seconds =
      now === undefined
        ? Math.floor(Date.now() / 1000)
        : Math.floor(Number(now) / 1000);
    const data = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: seconds,
    });
    if (
      !data ||
      data.typ !== 'password_reset' ||
      typeof data.jti !== 'string' ||
      !/^[a-f0-9]{32}$/.test(data.jti) ||
      !Number.isSafeInteger(Number(data.sub)) ||
      Number(data.sub) <= 0 ||
      !Number.isSafeInteger(data.iat) ||
      !Number.isSafeInteger(data.exp) ||
      data.iat > seconds + 30 ||
      data.exp <= seconds ||
      data.exp <= data.iat ||
      data.exp - data.iat > DEFAULT_RESET_TTL
    ) {
      return null;
    }
    return { ...data, sub: Number(data.sub) };
  } catch {
    return null;
  }
}

module.exports = {
  DEFAULT_TTL,
  DEFAULT_ACCESS_TTL,
  DEFAULT_REFRESH_TTL,
  DEFAULT_RESET_TTL,
  validarConfiguracionAuth,
  hashToken,
  signToken,
  verifyToken,
  signRefreshToken,
  verifyRefreshToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
};
