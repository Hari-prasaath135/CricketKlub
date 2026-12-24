import { Controller, Get, Param, Query } from '@nestjs/common';
import type { MatchSummary, PaginatedBallsResponse } from '@crcibuzz/contracts';
import { MatchesService } from './matches.service.js';

@Controller('matches')
export class MatchesController {
  constructor(private readonly matchesService: MatchesService) {}

  @Get()
  async listMatches(): Promise<MatchSummary[]> {
    return this.matchesService.getMatches();
  }

  @Get(':id/balls')
  async getBalls(
    @Param('id') matchId: string,
    @Query('since') since?: string,
    @Query('limit') limit?: string,
  ): Promise<PaginatedBallsResponse> {
    return this.matchesService.getBallsSince(matchId, since, limit);
  }
}
