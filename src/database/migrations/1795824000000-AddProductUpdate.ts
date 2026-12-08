import { MigrationInterface, QueryRunner } from 'typeorm';

// US-081 : version des produits (concurrence optimiste) et journal des modifications
export class AddProductUpdate1795824000000 implements MigrationInterface {
  name = 'AddProductUpdate1795824000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" ADD "version" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "CHK_products_version" CHECK ("version" >= 1)`,
    );
    await queryRunner.query(
      `CREATE TABLE "product_changes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "productId" uuid NOT NULL, "userId" uuid, "version" integer NOT NULL, "changes" jsonb NOT NULL, CONSTRAINT "UQ_product_changes_version" UNIQUE ("productId", "version"), CONSTRAINT "PK_product_changes" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_changes" ADD CONSTRAINT "FK_product_changes_product" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_changes" ADD CONSTRAINT "FK_product_changes_user" FOREIGN KEY ("userId") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    // Unicité conditionnement + grammage vérifiée au commit : une modification peut
    // échanger les grammages de deux formats sans violation transitoire.
    await queryRunner.query(
      `ALTER TABLE "product_formats" DROP CONSTRAINT "UQ_b9b5ec42752bbbc7ac4e510532e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_formats" ADD CONSTRAINT "UQ_product_formats_packaging_quantity" UNIQUE ("productId", "packaging", "quantity") DEFERRABLE INITIALLY DEFERRED`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "product_formats" DROP CONSTRAINT "UQ_product_formats_packaging_quantity"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_formats" ADD CONSTRAINT "UQ_b9b5ec42752bbbc7ac4e510532e" UNIQUE ("productId", "packaging", "quantity")`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_changes" DROP CONSTRAINT "FK_product_changes_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_changes" DROP CONSTRAINT "FK_product_changes_product"`,
    );
    await queryRunner.query(`DROP TABLE "product_changes"`);
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "CHK_products_version"`,
    );
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN "version"`);
  }
}
