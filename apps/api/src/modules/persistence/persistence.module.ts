import { Global, Module } from '@nestjs/common';
import { PrismaService, RedisService } from './persistence.service.js';

@Global()
@Module({
  providers: [PrismaService, RedisService],
  exports: [PrismaService, RedisService],
})
export class PersistenceModule {}
