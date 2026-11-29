import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { RealIpThrottlerGuard } from './common/guards/real-ip-throttler.guard.js';
import { validateEnv } from './config/env.validation.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CatalogueModule } from './modules/catalogue/catalogue.module.js';
import { CitationsModule } from './modules/citations/citations.module.js';
import { EditorModule } from './modules/editor/editor.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { LibraryModule } from './modules/library/library.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { SubmissionsModule } from './modules/submissions/submissions.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', 'apps/api/.env'],
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 300,
      },
    ]),
    PrismaModule,
    MailModule,
    JobsModule,
    AuthModule,
    UsersModule,
    CatalogueModule,
    SearchModule,
    FilesModule,
    CitationsModule,
    AdminModule,
    SubmissionsModule,
    ReviewsModule,
    EditorModule,
    NotificationsModule,
    LibraryModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: RealIpThrottlerGuard,
    },
  ],
})
export class AppModule {}
