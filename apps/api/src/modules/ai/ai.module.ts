import { Global, Module } from '@nestjs/common';
import { AiService } from './ai.service.js';
import { AskController } from './ask.controller.js';
import { CommentaryWorker } from './commentary.worker.js';
import { VoiceService } from './voice.service.js';

@Global()
@Module({
  controllers: [AskController],
  providers: [AiService, VoiceService, CommentaryWorker],
  exports: [AiService, VoiceService],
})
export class AiModule {}
