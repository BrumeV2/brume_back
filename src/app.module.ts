import { ShippingModule } from './modules/shipping/shipping.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { configurationLoaders, DatabaseConfig } from './config';
import { AdminModule } from './modules/admin/admin.module';
import { AdminSecurityModule } from './modules/admin-security/admin-security.module';
import { AuthModule } from './modules/auth/auth.module';
import { CartModule } from './modules/cart/cart.module';
import { ProductsModule } from './modules/products/products.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: configurationLoaders,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const db = config.getOrThrow<DatabaseConfig>('database');
        return {
          type: 'postgres',
          host: db.host,
          port: db.port,
          username: db.user,
          password: db.password,
          database: db.name,
          autoLoadEntities: true,
          synchronize: false,
        };
      },
    }),
    AdminModule,
    AdminSecurityModule,
    AuthModule,
    CartModule,
    ShippingModule,
    ProductsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
