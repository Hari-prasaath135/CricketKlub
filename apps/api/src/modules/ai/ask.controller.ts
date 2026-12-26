import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AskRequestSchema, type AskResponse } from '@crcibuzz/contracts';
import { JwtAuthGuard } from '../auth/auth.guard.js';
import { AiService } from './ai.service.js';

@Controller('matches')
export class AskController {
  constructor(@Inject(AiService) private readonly ai: AiService) {}

  @Post(':id/ask')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async ask(
    @Param('id') matchId: string,
    @Body() body: unknown,
  ): Promise<AskResponse> {
    const parsed = AskRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.ai.askMatch(matchId, parsed.data.question);
  }
}
