import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  AskRequestSchema,
  SpeakRequestSchema,
  TranscribeRequestSchema,
  type AskResponse,
  type SpeakResponse,
  type TranscribeResponse,
} from '@crcibuzz/contracts';
import { CurrentUser, JwtAuthGuard } from '../auth/auth.guard.js';
import type { AuthenticatedPrincipal } from '../auth/auth.types.js';
import { AiService } from './ai.service.js';
import { VoiceService } from './voice.service.js';

@Controller('matches')
export class AskController {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(VoiceService) private readonly voice: VoiceService,
  ) {}

  @Get(':id/ask')
  @UseGuards(JwtAuthGuard)
  async getHistory(
    @Param('id') matchId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<AskResponse[]> {
    return this.ai.getAskHistory(matchId, user.userId);
  }

  @Post(':id/ask')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async ask(
    @Param('id') matchId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<AskResponse> {
    const parsed = AskRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.ai.askMatch(matchId, parsed.data.question, user.userId);
  }

  @Post(':id/ask/transcribe')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async transcribe(@Body() body: unknown): Promise<TranscribeResponse> {
    const parsed = TranscribeRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.voice.transcribeAudio(parsed.data);
  }

  @Post(':id/ask/speak')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async speak(@Body() body: unknown): Promise<SpeakResponse> {
    const parsed = SpeakRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.voice.synthesizeSpeech(parsed.data);
  }
}
