import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

describe('Seeded database (e2e)', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is required for seed tests');
    }
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('has 500 articles and no null searchVector', async () => {
    const articleCount = await prisma.article.count();
    expect(articleCount).toBe(500);

    const nullVectorRows = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count
      FROM "Article"
      WHERE "searchVector" IS NULL
    `;
    expect(nullVectorRows[0]?.count).toBe(0);
  });

  it('has expected demo users, venues, subjects, and restricted mix', async () => {
    const demoEmails = [
      'reader@scholarhub.test',
      'subscriber@scholarhub.test',
      'author@scholarhub.test',
      'reviewer@scholarhub.test',
      'editor@scholarhub.test',
      'admin@scholarhub.test',
    ];
    const demoUsers = await prisma.user.findMany({
      where: { email: { in: demoEmails } },
      include: { roles: true },
    });
    expect(demoUsers).toHaveLength(6);

    const editor = demoUsers.find((u) => u.email === 'editor@scholarhub.test');
    expect(editor?.roles.filter((r) => r.role === 'EDITOR' && r.venueId !== null)).toHaveLength(2);

    const venueCount = await prisma.venue.count();
    expect(venueCount).toBe(6);

    const restrictedCount = await prisma.article.count({ where: { openAccess: false } });
    expect(restrictedCount).toBe(150);

    const refCount = await prisma.reference.count();
    expect(refCount).toBeGreaterThan(500);
  });
});
