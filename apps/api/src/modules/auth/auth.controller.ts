import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  LoginRequestSchema,
  RefreshTokenRequestSchema,
  SignupRequestSchema,
  type AuthResponse,
  type MeResponse,
  type SignupResponse,
} from '@crcibuzz/contracts';
import type { Request } from 'express';
import { CurrentUser, JwtAuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import type { AuthenticatedPrincipal } from './auth.types.js';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  private clientKey(req: Request): string {
    return req.ip ?? req.socket.remoteAddress ?? 'unknown';
  }

  @Post('signup')
  @HttpCode(HttpStatus.CREATED)
  async signup(
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<SignupResponse> {
    this.authService.enforceRateLimit('signup', this.clientKey(req));
    const parsed = SignupRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.authService.signup(parsed.data);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<AuthResponse> {
    this.authService.enforceRateLimit('login', this.clientKey(req));
    const parsed = LoginRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.authService.login(parsed.data);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async me(@CurrentUser() user: AuthenticatedPrincipal): Promise<MeResponse> {
    return this.authService.getMe(user.userId);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Body() body: unknown): Promise<AuthResponse> {
    const parsed = RefreshTokenRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.authService.refresh(parsed.data.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Body() body: unknown): Promise<{ ok: true }> {
    const parsed = RefreshTokenRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.authService.logout(parsed.data.refreshToken);
  }
}
