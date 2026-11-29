const nodemailer = require('nodemailer');
const { DEFAULT_RESET_TTL } = require('../security/tokens');

function getConfiguration(env = process.env) {
  const host = env.SMTP_HOST?.trim();
  const from = env.MAIL_FROM?.trim();
  const resetUrl = env.PASSWORD_RESET_URL?.trim();
  const port = Number(env.SMTP_PORT || 587);
  const secure = env.SMTP_SECURE === 'true';
  const user = env.SMTP_USER?.trim();
  const password = env.SMTP_PASSWORD;

  if (
    !host ||
    !from ||
    !resetUrl ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(
      'Configura SMTP_HOST, SMTP_PORT, MAIL_FROM y PASSWORD_RESET_URL',
    );
  }
  if (Boolean(user) !== Boolean(password)) {
    throw new Error('Configura SMTP_USER y SMTP_PASSWORD juntos');
  }
  if (
    env.SMTP_SECURE !== undefined &&
    !['true', 'false'].includes(env.SMTP_SECURE)
  ) {
    throw new Error('SMTP_SECURE debe ser true o false');
  }

  let parsedResetUrl;
  try {
    parsedResetUrl = new URL(resetUrl);
  } catch {
    throw new Error('PASSWORD_RESET_URL debe ser una URL válida');
  }
  if (!['http:', 'https:'].includes(parsedResetUrl.protocol)) {
    throw new Error('PASSWORD_RESET_URL debe usar HTTP o HTTPS');
  }

  return {
    host,
    port,
    secure,
    from,
    resetUrl: parsedResetUrl,
    ...(user ? { auth: { user, pass: password } } : {}),
  };
}

function validatePasswordResetMailerConfig(env = process.env) {
  if (env.NODE_ENV !== 'production') return;
  if (env.EXPOSE_RESET_TOKEN === 'true') {
    throw new Error('EXPOSE_RESET_TOKEN está prohibido en producción');
  }
  const config = getConfiguration(env);
  if (config.resetUrl.protocol !== 'https:') {
    throw new Error('PASSWORD_RESET_URL debe usar HTTPS en producción');
  }
}

async function sendPasswordResetEmail({ to, token }, env = process.env) {
  const config = getConfiguration(env);
  const resetUrl = new URL(config.resetUrl);
  resetUrl.searchParams.set('token', token);

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.auth ? { auth: config.auth } : {}),
  });
  await transporter.sendMail({
    from: config.from,
    to,
    subject: 'Recuperación de contraseña',
    text: `Para restablecer tu contraseña, abre este enlace. Vence en ${
      DEFAULT_RESET_TTL / 60
    } minutos: ${resetUrl.toString()}`,
  });
}

module.exports = {
  getConfiguration,
  validatePasswordResetMailerConfig,
  sendPasswordResetEmail,
};
