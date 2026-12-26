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
import { SimulateRequestSchema } from '@crcibuzz/contracts';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guard.js';
import { SimulatorService } from './simulator.service.js';

@Controller('matches')
export class SimulatorController {
  constructor(@Inject(SimulatorService) private readonly simulator: SimulatorService) {}

  @Post(':id/simulate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  async simulate(
    @Param('id') matchId: string,
    @Body() body: unknown,
  ) {
    const parsed = SimulateRequestSchema.safeParse(
      body === undefined || body === null ? undefined : body,
    );
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.simulator.triggerAdminSimulate(matchId, parsed.data ?? {});
  }
}
