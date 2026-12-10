import { MigrationInterface, QueryRunner } from 'typeorm';

// US-082 : archivage d'un produit (retrait de la vente sans suppression)
export class AddProductArchive1795996800000 implements MigrationInterface {
  name = 'AddProductArchive1795996800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" ADD "archived" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD "archivedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "products" ADD "archivedById" uuid`);
    // Un produit archivé porte toujours sa date d'archivage, un produit actif jamais
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "CHK_products_archived_at" CHECK ("archived" = ("archivedAt" IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_products_archived_by" FOREIGN KEY ("archivedById") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "FK_products_archived_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "CHK_products_archived_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" DROP COLUMN "archivedById"`,
    );
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "archivedAt"`);
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "archived"`);
  }
}
