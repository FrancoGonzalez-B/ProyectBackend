const { DataTypes } = require('sequelize');
const { sequelize } = require('../database');

const PasswordResetToken = sequelize.define(
  'PasswordResetToken',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    jti: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    usedAt: { type: DataTypes.DATE, allowNull: true },
  },
  {
    tableName: 'password_reset_tokens',
    timestamps: true,
  },
);

module.exports = PasswordResetToken;
