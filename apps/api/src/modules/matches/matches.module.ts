import { Module } from '@nestjs/common';
import { MatchWriteService } from './match-write.service.js';
import { MatchesController } from './matches.controller.js';
import { MatchesService } from './matches.service.js';

@Module({
  controllers: [MatchesController],
  providers: [MatchWriteService, MatchesService],
  exports: [MatchWriteService, MatchesService],
})
export class MatchesModule {}
