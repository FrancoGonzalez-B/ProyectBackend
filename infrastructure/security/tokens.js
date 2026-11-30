const {
  createHash,
  randomBytes,
  randomUUID,
} = require('node:crypto');
const jwt = require('jsonwebtoken');

const DEFAULT_TTL = Number(process.env.JWT_ACCESS_TTL) || 900;
const DEFAULT_ACCESS_TTL = DEFAULT_TTL;
const DEFAULT_REFRESH_TTL =
  Number(process.env.JWT_REFRESH_TTL) || 604800;
const DEFAULT_RESET_TTL = 900;

function validarSecreto(secret, nombre) {
  if (
    typeof secret !== 'string' ||
    Buffer.byteLength(secret, 'utf8') < 32
  ) {
    throw new Error(
      `Configura ${nombre} con un secreto aleatorio de al menos 32 bytes`,
    );
  }

  return secret;
}

function obtenerSecretoRefresh() {
  return process.env.JWT_REFRESH_SECRET || process.env.AUTH_SECRET;
}

function obtenerSecretoReset() {
  return process.env.JWT_RESET_SECRET || process.env.AUTH_SECRET;
}

function validarConfiguracionAuth(secret = process.env.AUTH_SECRET) {
  validarSecreto(secret, 'AUTH_SECRET');

  if (process.env.NODE_ENV === 'production') {
    const refreshSecret = validarSecreto(
      process.env.JWT_REFRESH_SECRET,
      'JWT_REFRESH_SECRET',
    );
    const resetSecret = validarSecreto(
      process.env.JWT_RESET_SECRET,
      'JWT_RESET_SECRET',
    );

    if (
      secret === refreshSecret ||
      secret === resetSecret ||
      refreshSecret === resetSecret
    ) {
      throw new Error(
        'AUTH_SECRET, JWT_REFRESH_SECRET y JWT_RESET_SECRET deben ser diferentes',
      );
    }
  }

  return secret;
}

function validarParametros(userId, now, ttl, maxTtl) {
  if (
    !Number.isSafeInteger(userId) ||
    userId <= 0 ||
    !Number.isFinite(now) ||
    !Number.isInteger(ttl) ||
    ttl < 1 ||
    ttl > maxTtl
  ) {
    throw new Error('Parámetros de token inválidos');
  }
}

function hashToken(token) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('Token inválido para generar hash');
  }

  return createHash('sha256').update(token).digest('hex');
}

function crearJwt(payload, secret) {
  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
  });
}

function verificarJwt(token, secret, now) {
  if (
    typeof token !== 'string' ||
    token.length > 4096 ||
    !Number.isFinite(now)
  ) {
    return null;
  }

  try {
    return jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: Math.floor(now / 1000),
    });
  } catch {
    return null;
  }
}

function signToken(
  userId,
  {
    role = 'customer',
    tokenVersion = 0,
    secret = process.env.AUTH_SECRET,
    now = Date.now(),
    ttl = DEFAULT_TTL,
  } = {},
) {
  validarSecreto(secret, 'AUTH_SECRET');
  validarParametros(userId, now, ttl, 86400);

  if (
    typeof role !== 'string' ||
    !Number.isSafeInteger(tokenVersion) ||
    tokenVersion < 0
  ) {
    throw new Error('Parámetros de token inválidos');
  }

  const iat = Math.floor(now / 1000);

  return crearJwt(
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
  );
}

function verifyToken(
  token,
  { secret = process.env.AUTH_SECRET, now = Date.now() } = {},
) {
  validarSecreto(secret, 'AUTH_SECRET');

  const data = verificarJwt(token, secret, now);
  if (!data) return null;

  const seconds = Math.floor(now / 1000);

  if (
    data.typ !== 'access' ||
    !Number.isSafeInteger(data.sub) ||
    data.sub <= 0 ||
    typeof data.role !== 'string' ||
    !Number.isSafeInteger(data.tokenVersion) ||
    data.tokenVersion < 0 ||
    !Number.isSafeInteger(data.iat) ||
    !Number.isSafeInteger(data.exp) ||
    data.exp <= seconds ||
    data.iat > seconds + 30 ||
    data.exp <= data.iat ||
    data.exp - data.iat > 86400 ||
    !/^[a-f0-9]{32}$/.test(data.jti || '')
  ) {
    return null;
  }

  return data;
}

function signRefreshToken(
  userId,
  {
    secret = obtenerSecretoRefresh(),
    now = Date.now(),
    ttl = DEFAULT_REFRESH_TTL,
    familyId = randomUUID(),
  } = {},
) {
  validarSecreto(secret, 'JWT_REFRESH_SECRET');
  validarParametros(userId, now, ttl, 2592000);

  if (
    typeof familyId !== 'string' ||
    familyId.length < 1 ||
    familyId.length > 64
  ) {
    throw new Error('Familia de refresh token inválida');
  }

  const iat = Math.floor(now / 1000);
  const token = crearJwt(
    {
      sub: userId,
      fid: familyId,
      typ: 'refresh',
      iat,
      exp: iat + ttl,
      jti: randomBytes(16).toString('hex'),
    },
    secret,
  );

  return {
    token,
    tokenHash: hashToken(token),
    familyId,
    expiresAt: new Date((iat + ttl) * 1000),
  };
}

function verifyRefreshToken(
  token,
  { secret = obtenerSecretoRefresh(), now = Date.now() } = {},
) {
  validarSecreto(secret, 'JWT_REFRESH_SECRET');

  const data = verificarJwt(token, secret, now);
  if (!data) return null;

  const seconds = Math.floor(now / 1000);

  if (
    data.typ !== 'refresh' ||
    !Number.isSafeInteger(data.sub) ||
    data.sub <= 0 ||
    typeof data.fid !== 'string' ||
    data.fid.length < 1 ||
    data.fid.length > 64 ||
    !Number.isSafeInteger(data.iat) ||
    !Number.isSafeInteger(data.exp) ||
    data.exp <= seconds ||
    data.iat > seconds + 30 ||
    data.exp <= data.iat ||
    data.exp - data.iat > 2592000 ||
    !/^[a-f0-9]{32}$/.test(data.jti || '')
  ) {
    return null;
  }

  return data;
}

function signPasswordResetToken(
  userId,
  {
    secret = obtenerSecretoReset(),
    now = Date.now(),
    ttl = DEFAULT_RESET_TTL,
  } = {},
) {
  validarSecreto(secret, 'JWT_RESET_SECRET');
  validarParametros(userId, now, ttl, 3600);

  const iat = Math.floor(now / 1000);
  const jti = randomBytes(16).toString('hex');

  const token = crearJwt(
    {
      sub: userId,
      typ: 'password-reset',
      iat,
      exp: iat + ttl,
      jti,
    },
    secret,
  );

  return {
    token,
    jti,
    tokenHash: hashToken(token),
    expiresAt: new Date((iat + ttl) * 1000),
    expiraEn: ttl,
  };
}

function verifyPasswordResetToken(
  token,
  { secret = obtenerSecretoReset(), now = Date.now() } = {},
) {
  validarSecreto(secret, 'JWT_RESET_SECRET');

  const data = verificarJwt(token, secret, now);
  if (!data) return null;

  const seconds = Math.floor(now / 1000);

  if (
    data.typ !== 'password-reset' ||
    !Number.isSafeInteger(data.sub) ||
    data.sub <= 0 ||
    !Number.isSafeInteger(data.iat) ||
    !Number.isSafeInteger(data.exp) ||
    data.exp <= seconds ||
    data.iat > seconds + 30 ||
    data.exp <= data.iat ||
    data.exp - data.iat > 3600 ||
    !/^[a-f0-9]{32}$/.test(data.jti || '')
  ) {
    return null;
  }

  return data;
}

module.exports = {
  DEFAULT_TTL,
  DEFAULT_ACCESS_TTL,
  DEFAULT_REFRESH_TTL,
  DEFAULT_RESET_TTL,
  validarConfiguracionAuth,
  validarSecreto,
  hashToken,
  signToken,
  verifyToken,
  signRefreshToken,
  verifyRefreshToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
};
