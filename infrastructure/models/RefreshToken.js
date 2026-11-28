const { DataTypes } = require('sequelize');
const { sequelize } = require('../database');

const RefreshToken = sequelize.define(
  'RefreshToken',
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    familyId: { type: DataTypes.STRING(36), allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    revokedAt: { type: DataTypes.DATE, allowNull: true },
    replacedByTokenHash: { type: DataTypes.STRING(64), allowNull: true },
  },
  {
    tableName: 'refresh_tokens',
    timestamps: true,
  },
);

module.exports = RefreshToken;
