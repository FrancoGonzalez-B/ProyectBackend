class RefreshTokenRepositorySQL {
  constructor(RefreshTokenModel) {
    this.model = RefreshTokenModel;
    this.sequelize = RefreshTokenModel?.sequelize || null;
  }

  async create({ userId, tokenHash, familyId, expiresAt }, options = {}) {
    return this.model.create(
      {
        userId,
        tokenHash,
        familyId,
        expiresAt,
        revokedAt: null,
        replacedByTokenHash: null,
      },
      options,
    );
  }

  async findByTokenHash(tokenHash, options = {}) {
    return this.model.findOne({ where: { tokenHash }, ...options });
  }

  async markRotated(tokenHash, replacedByTokenHash, revokedAt = new Date(), options = {}) {
    const [affectedCount] = await this.model.update(
      { revokedAt, replacedByTokenHash },
      { where: { tokenHash, revokedAt: null }, ...options },
    );
    return affectedCount;
  }

  async revokeByTokenHash(tokenHash, revokedAt = new Date(), options = {}) {
    const [affectedCount] = await this.model.update(
      { revokedAt },
      { where: { tokenHash, revokedAt: null }, ...options },
    );
    return affectedCount;
  }

  async revokeFamily(familyId, revokedAt = new Date(), options = {}) {
    const [affectedCount] = await this.model.update(
      { revokedAt },
      { where: { familyId, revokedAt: null }, ...options },
    );
    return affectedCount;
  }

  async revokeAllForUser(userId, revokedAt = new Date(), options = {}) {
    const [affectedCount] = await this.model.update(
      { revokedAt },
      { where: { userId, revokedAt: null }, ...options },
    );
    return affectedCount;
  }
}

module.exports = RefreshTokenRepositorySQL;