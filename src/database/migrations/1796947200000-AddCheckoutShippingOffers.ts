import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCheckoutShippingOffers1796947200000 implements MigrationInterface {
  name = 'AddCheckoutShippingOffers1796947200000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "contextes_checkout" ADD "livraison" jsonb',
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "contextes_checkout" DROP COLUMN "livraison"',
    );
  }
}
