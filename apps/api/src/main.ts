import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './common/app.setup.js';
import { PrismaService } from './prisma/prisma.service.js';
import { seedCatalog } from './prisma/seed-catalog.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app, { swagger: true });

  const config = app.get(ConfigService);
  const port = config.get<number>('PORT', 4000);
  await app.listen(port);

  if (config.get<string>('SEED_ON_EMPTY') === 'true') {
    const logger = new Logger('DemoBootstrap');
    const prisma = app.get(PrismaService);
    const storageDir = config.get<string>('STORAGE_DIR', './storage');
    const seedPassword = config.get<string>('SEED_PASSWORD');

    void (async () => {
      try {
        const [venueCount, articleCount] = await Promise.all([
          prisma.venue.count(),
          prisma.article.count(),
        ]);
        if (venueCount === 0 && articleCount === 0) {
          logger.log('Empty database detected with SEED_ON_EMPTY=true; seeding demo catalog...');
          const result = await seedCatalog(prisma, {
            storageDir,
            seedPassword,
            skipPdfExtract: true,
          });
          logger.log(
            `Demo seed complete: ${result.venues} venues, ${result.issues} issues, ${result.articles} articles.`,
          );
        }
      } catch (err) {
        logger.error(
          `Demo seed failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    })();
  }
}
await bootstrap();
