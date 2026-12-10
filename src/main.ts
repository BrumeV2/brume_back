import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { StructuredLogger } from './common/logging/structured.logger';
import { AppConfig } from './config';

async function bootstrap() {
  const logger = new StructuredLogger();
  const app = await NestFactory.create(AppModule, { logger });
  const configService = app.get(ConfigService);
  const appConfig = configService.getOrThrow<AppConfig>('app');

  configureApp(app, logger);

  // Swagger : UI sur /api/docs, spec JSON sur /api/docs-json
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Brume API')
    .setDescription('API e-commerce Brume : thé, café et CBD')
    .setVersion('1.3.0')
    .addCookieAuth(
      'brume_session',
      { type: 'apiKey', in: 'cookie' },
      'sessionCookie',
    )
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: { persistAuthorization: true },
  });

  await app.listen(appConfig.port);
  logger.log(
    JSON.stringify({
      event: 'SERVER_STARTED',
      port: appConfig.port,
      logLevel: appConfig.logLevel,
      message: `API Brume demarree sur le port ${appConfig.port}`,
    }),
    'Bootstrap',
  );
}
void bootstrap();
