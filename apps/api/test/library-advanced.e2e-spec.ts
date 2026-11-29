import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Library, author profiles, and advanced search (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let userAToken: string;
  let userBToken: string;
  let authorId: string;
  let sampleArticleId: string;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const emailA = `lib.a.${Date.now()}@scholarhub.test`;
    const emailB = `lib.b.${Date.now()}@scholarhub.test`;
    createdEmails.push(emailA, emailB);

    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'User A', email: emailA, password: 'Password123!' })
      .expect(201);
    userAToken = regA.body.accessToken as string;

    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'User B', email: emailB, password: 'Password123!' })
      .expect(201);
    userBToken = regB.body.accessToken as string;

    const author = await prisma.user.findUniqueOrThrow({
      where: { email: 'author@scholarhub.test' },
    });
    authorId = author.id;

    const article = await prisma.article.findFirstOrThrow();
    sampleArticleId = article.id;
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    await app.close();
  });

  it('isolates reading lists and saved searches per user and manages follows + author profiles', async () => {
    // User A creates reading list and adds article
    const listRes = await request(app.getHttpServer())
      .post('/api/v1/me/lists')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Must Read' })
      .expect(201);
    const listId = listRes.body.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/me/lists/${listId}/items`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ articleId: sampleArticleId })
      .expect(201);

    // User B cannot read, rename, add item, remove item, or delete User A's list
    await request(app.getHttpServer())
      .get(`/api/v1/me/lists/${listId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/me/lists/${listId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ name: 'Hijacked' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/me/lists/${listId}/items`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ articleId: sampleArticleId })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/v1/me/lists/${listId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);

    // User A creates saved search; User B cannot delete it
    const savedRes = await request(app.getHttpServer())
      .post('/api/v1/me/searches')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'Consensus Papers', query: { q: 'Consensus', openAccess: true } })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/me/searches/${savedRes.body.id}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);

    // Follow author + inspect author profile
    await request(app.getHttpServer())
      .post('/api/v1/me/follows')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ authorId })
      .expect(201);

    const profileAsA = await request(app.getHttpServer())
      .get(`/api/v1/authors/${authorId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    expect(profileAsA.body.isFollowing).toBe(true);
    expect(profileAsA.body.email).toBeUndefined();
    expect(profileAsA.body.passwordHash).toBeUndefined();
    expect(profileAsA.body.publications.length).toBeGreaterThan(0);
    expect(profileAsA.body.coAuthors.length).toBeGreaterThan(0);
    expect(profileAsA.body.metrics.publicationCount).toBeGreaterThan(0);

    const profileAsGuest = await request(app.getHttpServer())
      .get(`/api/v1/authors/${authorId}`)
      .expect(200);
    expect(profileAsGuest.body.isFollowing).toBe(false);

    // Unfollow
    await request(app.getHttpServer())
      .delete(`/api/v1/me/follows/${authorId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
  });

  it('evaluates advanced search operators top to bottom and neutralizes SQL injection attempts', async () => {
    // Top-to-bottom evaluation: (title:Adaptive AND title:NonexistentTermXYZ) OR author:Alex
    // Since AND is evaluated first (yields false), then OR author:Alex yields Alex's papers!
    const orRes = await request(app.getHttpServer())
      .post('/api/v1/search/advanced')
      .send({
        rows: [
          { field: 'title', term: 'Adaptive', operator: 'AND' },
          { field: 'title', term: 'NonexistentTermXYZ', operator: 'AND' },
          { field: 'author', term: 'Alex', operator: 'OR' },
        ],
      })
      .expect(200);
    expect(orRes.body.total).toBeGreaterThan(0);

    // NOT operator excludes matching term
    const withAll = await request(app.getHttpServer())
      .post('/api/v1/search/advanced')
      .send({
        rows: [{ field: 'title', term: 'Adaptive', operator: 'AND' }],
      })
      .expect(200);
    const withNot = await request(app.getHttpServer())
      .post('/api/v1/search/advanced')
      .send({
        rows: [
          { field: 'title', term: 'Adaptive', operator: 'AND' },
          { field: 'keywords', term: 'bayesian', operator: 'NOT' },
        ],
      })
      .expect(200);
    expect(withNot.body.total).toBeLessThanOrEqual(withAll.body.total);

    // Full-text and abstract fields work cleanly
    const fullTextRes = await request(app.getHttpServer())
      .post('/api/v1/search/advanced')
      .send({
        rows: [
          { field: 'abstract', term: 'benchmark', operator: 'AND' },
          { field: 'fullText', term: 'telemetry', operator: 'AND' },
        ],
      })
      .expect(200);
    expect(fullTextRes.body.total).toBeGreaterThan(0);

    // SQL injection attempt is safely parameterized and does not drop or error
    await request(app.getHttpServer())
      .post('/api/v1/search/advanced')
      .send({
        rows: [
          {
            field: 'title',
            term: "anything' OR '1'='1'; DROP TABLE \"Article\"; --",
            operator: 'AND',
          },
        ],
      })
      .expect(200);

    const countAfter = await prisma.article.count();
    expect(countAfter).toBeGreaterThanOrEqual(500);
  });
});
