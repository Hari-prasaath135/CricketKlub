import { Global, Module } from '@nestjs/common';
import { AiService } from './ai.service.js';
import { AskController } from './ask.controller.js';
import { CommentaryWorker } from './commentary.worker.js';

@Global()
@Module({
  controllers: [AskController],
  providers: [AiService, CommentaryWorker],
  exports: [AiService],
})
export class AiModule {}
