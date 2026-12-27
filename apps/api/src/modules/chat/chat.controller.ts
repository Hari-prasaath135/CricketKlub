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
  async getChat(@Param('id') matchId: string): Promise<ChatMessageDto[]> {
    return this.chatService.listApprovedMessages(matchId);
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
}
