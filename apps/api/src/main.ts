import 'dotenv/config';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Server as HttpServer } from 'node:http';
import { AppModule } from './app.module.js';
import { getEnv } from './modules/config/env.js';
import { WsGateway } from './modules/realtime/ws.gateway.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const logger = new Logger('Bootstrap');

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  });
  app.enableShutdownHooks();

  await app.listen(env.PORT);
  const httpServer = app.getHttpServer() as HttpServer;
  const wsGateway = app.get(WsGateway);
  wsGateway.attachToServer(httpServer);

  logger.log(`Crcibuzz API listening on http://localhost:${env.PORT}/api`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
