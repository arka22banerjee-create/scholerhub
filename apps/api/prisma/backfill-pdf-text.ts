import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { extractText } from 'unpdf';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { refreshSearchVector } from '../src/modules/search/search-vector.js';

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }
  const storageDir = path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    const articles = await prisma.article.findMany({
      select: {
        id: true,
        file: { select: { storageKey: true } },
      },
    });

    let updated = 0;
    for (let i = 0; i < articles.length; i += 25) {
      const batch = articles.slice(i, i + 25);
      await Promise.all(
        batch.map(async (article) => {
          const buf = await readFile(path.join(storageDir, article.file.storageKey));
          const extracted = await extractText(new Uint8Array(buf), { mergePages: true });
          const text = (extracted.text ?? '').replace(/\s+/g, ' ').trim();
          if (text.length > 0) {
            await prisma.article.update({
              where: { id: article.id },
              data: { fullText: text },
            });
            await refreshSearchVector(prisma, article.id);
            updated += 1;
          }
        }),
      );
    }

    console.log(`Backfilled PDF fullText and refreshed searchVector for ${updated} articles.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
