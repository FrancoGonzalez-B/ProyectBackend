class RefreshTokenRepositorySQL {
  constructor(RefreshTokenModel) {
    this.model = RefreshTokenModel;
  }

  async create({ userId, tokenHash, familyId, expiresAt }) {
    return this.model.create({
      userId,
      tokenHash,
      familyId,
      expiresAt,
      revokedAt: null,
      replacedByTokenHash: null,
    });
  }

  async findByTokenHash(tokenHash) {
    return this.model.findOne({ where: { tokenHash } });
  }

  async markRotated(tokenHash, replacedByTokenHash, revokedAt = new Date()) {
    await this.model.update(
      { revokedAt, replacedByTokenHash },
      { where: { tokenHash, revokedAt: null } },
    );
  }

  async revokeByTokenHash(tokenHash, revokedAt = new Date()) {
    await this.model.update(
      { revokedAt },
      { where: { tokenHash, revokedAt: null } },
    );
  }

  async revokeFamily(familyId, revokedAt = new Date()) {
    await this.model.update(
      { revokedAt },
      { where: { familyId, revokedAt: null } },
    );
  }

  async revokeAllForUser(userId, revokedAt = new Date(), transaction) {
    await this.model.update(
      { revokedAt },
      {
        where: { userId, revokedAt: null },
        ...(transaction ? { transaction } : {}),
      },
    );
  }
}

module.exports = RefreshTokenRepositorySQL;
