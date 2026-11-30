'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.addIndex('password_reset_tokens', ['userId'], {
      name: 'idx_password_reset_tokens_userId',
    });

    await queryInterface.addConstraint('password_reset_tokens', {
      fields: ['userId'],
      type: 'foreign key',
      name: 'fk_password_reset_tokens_userId',
      references: {
        table: 'users',
        field: 'id',
      },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeConstraint(
      'password_reset_tokens',
      'fk_password_reset_tokens_userId',
    );

    await queryInterface.removeIndex(
      'password_reset_tokens',
      'idx_password_reset_tokens_userId',
    );
  },
};
