import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ChatMessageDto } from '@crcibuzz/contracts';
import type { Prisma } from '@prisma/client';
import { AiService } from '../ai/ai.service.js';
import { OutboxPublisher } from '../events/outbox.publisher.js';
import { PrismaService } from '../persistence/persistence.service.js';

@Injectable()
export class ChatService {
  private readonly rateBuckets = new Map<string, number[]>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(OutboxPublisher) private readonly outbox: OutboxPublisher,
  ) {}

  private enforceRateLimit(userId: string): void {
    const now = Date.now();
    const windowMs = 10_000;
    const recent = (this.rateBuckets.get(userId) ?? []).filter(
      (ts) => now - ts < windowMs,
    );
    if (recent.length >= 5) {
      throw new HttpException(
        'Too many chat messages; please slow down',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.rateBuckets.set(userId, recent);
  }

  async submitMessage(params: {
    matchId: string;
    userId: string;
    userName: string;
    text: string;
  }): Promise<ChatMessageDto> {
    const match = await this.prisma.match.findUnique({
      where: { id: params.matchId },
      select: { id: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${params.matchId}' not found`);
    }

    this.enforceRateLimit(params.userId);

    // Always persist PENDING first; never broadcast unchecked content
    const pending = await this.prisma.chatMessage.create({
      data: {
        matchId: params.matchId,
        userId: params.userId,
        text: params.text.trim(),
        moderationStatus: 'PENDING',
      },
    });

    let finalStatus: 'APPROVED' | 'REJECTED' | 'HELD' = 'HELD';
    let moderationReason: string | null = null;

    try {
      const decision = await this.ai.moderateChat(pending.text);
      finalStatus = decision.status;
      moderationReason = decision.reason ?? null;
    } catch {
      finalStatus = 'HELD';
      moderationReason = 'Moderation service unavailable; held for review';
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.chatMessage.update({
        where: { id: pending.id },
        data: {
          moderationStatus: finalStatus,
          moderationReason,
        },
      });

      const dto: ChatMessageDto = {
        id: row.id,
        matchId: row.matchId,
        userId: row.userId,
        userName: params.userName,
        text: row.text,
        moderationStatus: finalStatus,
        createdAt: row.createdAt.toISOString(),
      };

      if (finalStatus === 'APPROVED') {
        await tx.outboxEvent.create({
          data: {
            eventType: 'chat',
            matchId: row.matchId,
            seq: null,
            dedupeKey: `chat:${row.id}`,
            payload: {
              type: 'chat',
              message: dto,
            } as unknown as Prisma.InputJsonValue,
          },
        });
      }

      return dto;
    });

    if (finalStatus === 'APPROVED') {
      this.outbox.triggerDrain();
    }

    return updated;
  }

  async listApprovedMessages(
    matchId: string,
    viewerUserId: string,
  ): Promise<ChatMessageDto[]> {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true },
    });
    if (!match) {
      throw new NotFoundException(`Match '${matchId}' not found`);
    }

    const blocks = await this.prisma.userBlock.findMany({
      where: { blockerId: viewerUserId },
      select: { blockedUserId: true },
    });
    const blockedIds = blocks.map((b) => b.blockedUserId);

    const rows = await this.prisma.chatMessage.findMany({
      where: {
        matchId,
        moderationStatus: 'APPROVED',
        userId: blockedIds.length > 0 ? { notIn: blockedIds } : undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        user: { select: { name: true } },
      },
    });

    return rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.matchId,
      userId: r.userId,
      userName: r.user.name,
      text: r.text,
      moderationStatus: r.moderationStatus,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async reportMessage(params: {
    messageId: string;
    reporterId: string;
    reason: string;
  }): Promise<{ ok: true }> {
    const msg = await this.prisma.chatMessage.findUnique({
      where: { id: params.messageId },
      select: { id: true },
    });
    if (!msg) {
      throw new NotFoundException('Message not found');
    }
    await this.prisma.chatReport.upsert({
      where: {
        messageId_reporterId: {
          messageId: params.messageId,
          reporterId: params.reporterId,
        },
      },
      create: {
        messageId: params.messageId,
        reporterId: params.reporterId,
        reason: params.reason,
      },
      update: { reason: params.reason },
    });
    return { ok: true };
  }

  async blockUser(blockerId: string, blockedUserId: string): Promise<{ ok: true }> {
    await this.prisma.userBlock.upsert({
      where: {
        blockerId_blockedUserId: { blockerId, blockedUserId },
      },
      create: { blockerId, blockedUserId },
      update: {},
    });
    return { ok: true };
  }
}
