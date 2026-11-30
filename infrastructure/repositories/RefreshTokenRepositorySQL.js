class RefreshTokenRepositorySQL {
  constructor(RefreshTokenModel) {
    this.model = RefreshTokenModel;
  }

  async create({ userId, tokenHash, familyId, expiresAt }, transaction) {
    return this.model.create(
      {
        userId,
        tokenHash,
        familyId,
        expiresAt,
        revokedAt: null,
        replacedByTokenHash: null,
      },
      transaction ? { transaction } : {},
    );
  }

  async findByTokenHash(tokenHash) {
    return this.model.findOne({ where: { tokenHash } });
  }

  async markRotated(
    tokenHash,
    replacedByTokenHash,
    revokedAt = new Date(),
    transaction,
  ) {
    const [affectedRows] = await this.model.update(
      { revokedAt, replacedByTokenHash },
      {
        where: { tokenHash, revokedAt: null },
        ...(transaction ? { transaction } : {}),
      },
    );

    return affectedRows;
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
