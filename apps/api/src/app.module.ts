import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { CoreDatabaseModule } from './common/prisma/core-database.module';
import {
  EnvelopeAndAuditInterceptor,
  GlobalExceptionFilter,
} from './common/interceptors/http-envelope';
import { JwtAuthGuard, PermissionsGuard } from './common/guards/rbac.guards';
import { AuthModule } from './modules/auth/auth.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { CrmModule } from './modules/crm/crm.module';
import { TrainingModule } from './modules/training/training.module';
import { FinanceModule } from './modules/finance/finance.module';
import { TeamModule } from './modules/team/team.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { MarketingModule } from './modules/marketing/marketing.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { ReportsModule } from './modules/reports/reports.module';
import { AiModule } from './modules/ai/ai.module';
import { AutomationsModule } from './modules/automations/automations.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { CommunicationsModule } from './modules/communications/communications.module';
import { SettingsModule } from './modules/settings/settings.module';
import { LifecycleModule } from './modules/lifecycle/lifecycle.module';
import { SupportModule } from './modules/support/support.module';
import { PortalModule } from './modules/portal/portal.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 180,
      },
    ]),
    CoreDatabaseModule,
    AuthModule,
    JobsModule,
    RealtimeModule,
    CrmModule,
    TrainingModule,
    FinanceModule,
    TeamModule,
    TasksModule,
    MarketingModule,
    DocumentsModule,
    ReportsModule,
    AiModule,
    AutomationsModule,
    LifecycleModule,
    SupportModule,
    PortalModule,
    IntegrationsModule,
    CommunicationsModule,
    SettingsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: EnvelopeAndAuditInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
