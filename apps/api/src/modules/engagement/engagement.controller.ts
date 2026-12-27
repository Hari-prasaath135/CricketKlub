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
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreatePredictionRequestSchema,
  type LeaderboardEntry,
  type PredictionDto,
} from '@crcibuzz/contracts';
import { CurrentUser, JwtAuthGuard } from '../auth/auth.guard.js';
import type { AuthenticatedPrincipal } from '../auth/auth.types.js';
import { EngagementService } from './engagement.service.js';

@Controller('matches')
export class EngagementController {
  constructor(@Inject(EngagementService) private readonly engagement: EngagementService) {}

  @Post(':id/predictions')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async createPrediction(
    @Param('id') matchId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<PredictionDto> {
    const parsed = CreatePredictionRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.engagement.createPrediction({
      userId: user.userId,
      matchId,
      innings: parsed.data.innings,
      over: parsed.data.over,
      bucket: parsed.data.bucket,
    });
  }

  @Get(':id/predictions/me')
  @UseGuards(JwtAuthGuard)
  async getMyPredictions(
    @Param('id') matchId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<PredictionDto[]> {
    return this.engagement.getMyPredictions(user.userId, matchId);
  }

  @Get(':id/leaderboard')
  @UseGuards(JwtAuthGuard)
  async getLeaderboard(
    @Param('id') matchId: string,
    @Query('scope') scope?: string,
  ): Promise<LeaderboardEntry[]> {
    return this.engagement.getLeaderboard(matchId, scope === 'match' ? 'match' : 'all');
  }
}
