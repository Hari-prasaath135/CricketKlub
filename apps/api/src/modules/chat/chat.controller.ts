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
  CreateChatRequestSchema,
  ReportChatRequestSchema,
  type ChatMessageDto,
} from '@crcibuzz/contracts';
import { CurrentUser, JwtAuthGuard } from '../auth/auth.guard.js';
import type { AuthenticatedPrincipal } from '../auth/auth.types.js';
import { ChatService } from './chat.service.js';

@Controller('matches')
export class ChatController {
  constructor(@Inject(ChatService) private readonly chatService: ChatService) {}

  @Get(':id/chat')
  @UseGuards(JwtAuthGuard)
  async getChat(
    @Param('id') matchId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<ChatMessageDto[]> {
    return this.chatService.listApprovedMessages(matchId, user.userId);
  }

  @Post(':id/chat')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.CREATED)
  async postChat(
    @Param('id') matchId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<ChatMessageDto> {
    const parsed = CreateChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.chatService.submitMessage({
      matchId,
      userId: user.userId,
      userName: user.name,
      text: parsed.data.text,
    });
  }

  @Post(':id/chat/:messageId/report')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async reportChat(
    @Param('messageId') messageId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<{ ok: true }> {
    const parsed = ReportChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }
    return this.chatService.reportMessage({
      messageId,
      reporterId: user.userId,
      reason: parsed.data.reason,
    });
  }

  @Post(':id/chat/block/:targetUserId')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async blockUser(
    @Param('targetUserId') targetUserId: string,
    @CurrentUser() user: AuthenticatedPrincipal,
  ): Promise<{ ok: true }> {
    return this.chatService.blockUser(user.userId, targetUserId);
  }
}
