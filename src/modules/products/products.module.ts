import { AvailabilityService } from './availability/availability.service';
import { Module } from '@nestjs/common';
import { AdminProductsController } from './admin-products.controller';
import { AdminProductsService } from './admin-products.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminSecurityModule } from '../admin-security/admin-security.module';
import { Box } from './entities/box.entity';
import { Ingredient } from './entities/ingredient.entity';
import { ProductChange } from './entities/product-change.entity';
import { ProductFormat } from './entities/product-format.entity';
import { Product } from './entities/product.entity';
import { ProfileProduct } from './entities/profile-product.entity';
import { IngredientsController } from './ingredients.controller';
import { IngredientsService } from './ingredients.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Product,
      ProductFormat,
      Ingredient,
      Box,
      ProfileProduct,
      ProductChange,
    ]),
    AdminSecurityModule,
  ],
  controllers: [
    ProductsController,
    IngredientsController,
    AdminProductsController,
  ],
  providers: [
    ProductsService,
    IngredientsService,
    AvailabilityService,
    AdminProductsService,
  ],
  exports: [AvailabilityService],
})
export class ProductsModule {}
