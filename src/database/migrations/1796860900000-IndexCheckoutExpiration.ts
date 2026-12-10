import { MigrationInterface, QueryRunner } from 'typeorm';

export class IndexCheckoutExpiration1796860900000 implements MigrationInterface {
  name = 'IndexCheckoutExpiration1796860900000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_checkout_expiration" ON "contextes_checkout" (((snapshot->>'expiresAt')::numeric)) WHERE finalized_at IS NULL`,
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "IDX_checkout_expiration"');
  }
}
