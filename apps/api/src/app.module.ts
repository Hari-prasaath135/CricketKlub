import { Module } from '@nestjs/common';
import { AiModule } from './modules/ai/ai.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { EngagementModule } from './modules/engagement/engagement.module.js';
import { EventsModule } from './modules/events/events.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { MatchesModule } from './modules/matches/matches.module.js';
import { PersistenceModule } from './modules/persistence/persistence.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { SimulatorModule } from './modules/simulator/simulator.module.js';

@Module({
  imports: [
    PersistenceModule,
    AuthModule,
    EventsModule,
    AiModule,
    HealthModule,
    MatchesModule,
    SimulatorModule,
    RealtimeModule,
    EngagementModule,
    ChatModule,
  ],
})
export class AppModule {}
