import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCheckoutShippingAddresses1796860800000 implements MigrationInterface {
  name = 'CreateCheckoutShippingAddresses1796860800000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "contextes_checkout" (
      "id" uuid PRIMARY KEY,
      "utilisateur_id" uuid NOT NULL,
      CONSTRAINT "FK_checkout_utilisateur" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateurs"("id") ON DELETE CASCADE,
      "snapshot" jsonb NOT NULL,
      "adresse_livraison" jsonb,
      "validation_adresse" varchar(30),
      "adresse_updated_at" timestamptz,
      "finalized_at" timestamptz,
      CONSTRAINT "CHK_checkout_validation" CHECK ("validation_adresse" IN ('local_only', 'shippo_verified'))
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_checkout_utilisateur" ON "contextes_checkout" ("utilisateur_id")',
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "contextes_checkout"');
  }
}
