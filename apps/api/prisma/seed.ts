import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { seedCatalog } from '../src/prisma/seed-catalog.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to run database seed when NODE_ENV=production');
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to run seed');
  }

  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const result = await seedCatalog(prisma, {
      storageDir: process.env.STORAGE_DIR || './storage',
      seedPassword: process.env.SEED_PASSWORD,
    });
    console.log(`Seed complete: ${result.venues} venues, ${result.issues} issues, ${result.articles} articles.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
