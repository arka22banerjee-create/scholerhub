import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { refreshSearchVector } from '../src/modules/search/search-vector.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Search, browse, and articles (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tempArticleIds: string[] = [];
  const tempFileIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (tempArticleIds.length > 0) {
      await prisma.article.deleteMany({ where: { id: { in: tempArticleIds } } });
    }
    if (tempFileIds.length > 0) {
      await prisma.storedFile.deleteMany({ where: { id: { in: tempFileIds } } });
    }
    await app.close();
  });

  it('lists all 500 articles on empty query, paginates, and handles special characters', async () => {
    const emptyRes = await request(app.getHttpServer()).get('/api/v1/search').expect(200);
    expect(emptyRes.body.total).toBe(500);
    expect(emptyRes.body.page).toBe(1);
    expect(emptyRes.body.pageSize).toBe(20);
    expect(emptyRes.body.items).toHaveLength(20);
    expect(emptyRes.body.facets.openAccess.open).toBe(350);
    expect(emptyRes.body.facets.openAccess.restricted).toBe(150);

    // Relevance fallback on empty query is newest
    const dates = emptyRes.body.items.map((a: { publishedAt: string }) =>
      new Date(a.publishedAt).getTime(),
    );
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i - 1]).toBeGreaterThanOrEqual(dates[i]!);
    }

    const page2 = await request(app.getHttpServer()).get('/api/v1/search?page=2').expect(200);
    expect(page2.body.page).toBe(2);
    expect(page2.body.items).toHaveLength(20);
    expect(page2.body.items[0].id).not.toBe(emptyRes.body.items[0].id);

    // Special characters never crash
    const special = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: "??? !!! (a & b) | 'quoted-token' %" })
      .expect(200);
    expect(special.body.items).toEqual([]);
    expect(special.body.total).toBe(0);
  });

  it('ranks title matches above abstract matches', async () => {
    const issue = await prisma.issue.findFirstOrThrow();
    const token = `zephyrometer${Date.now()}`;

    const file1 = await prisma.storedFile.create({
      data: {
        storageKey: `test/${token}-1.pdf`,
        originalName: 't1.pdf',
        size: 100,
        mimeType: 'application/pdf',
        checksum: createHash('sha256').update('1').digest('hex'),
      },
    });
    const file2 = await prisma.storedFile.create({
      data: {
        storageKey: `test/${token}-2.pdf`,
        originalName: 't2.pdf',
        size: 100,
        mimeType: 'application/pdf',
        checksum: createHash('sha256').update('2').digest('hex'),
      },
    });
    tempFileIds.push(file1.id, file2.id);

    const abstractMatch = await prisma.article.create({
      data: {
        issueId: issue.id,
        fileId: file1.id,
        title: 'Generic Experimental Study on Optics',
        abstract: `This abstract discusses ${token} calibration in detail.`,
        keywords: ['optics'],
        doiSample: `10.0000/test.${token}.1`,
        openAccess: true,
        publishedAt: new Date('2026-06-01T00:00:00Z'),
      },
    });

    const titleMatch = await prisma.article.create({
      data: {
        issueId: issue.id,
        fileId: file2.id,
        title: `Advances in ${token} Architecture`,
        abstract: 'Unrelated abstract summary without the target term.',
        keywords: ['architecture'],
        doiSample: `10.0000/test.${token}.2`,
        openAccess: true,
        publishedAt: new Date('2022-06-01T00:00:00Z'),
      },
    });
    tempArticleIds.push(abstractMatch.id, titleMatch.id);

    await refreshSearchVector(prisma, abstractMatch.id);
    await refreshSearchVector(prisma, titleMatch.id);

    const res = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: token, sort: 'relevance' })
      .expect(200);

    expect(res.body.total).toBe(2);
    expect(res.body.items[0].id).toBe(titleMatch.id);
    expect(res.body.items[1].id).toBe(abstractMatch.id);
  });

  it('supports every filter, sort, and facet', async () => {
    const filtered = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({
        yearFrom: 2024,
        yearTo: 2025,
        type: 'conference',
        openAccess: 'false',
        subject: 'Computer Science',
        sort: 'cited',
      })
      .expect(200);

    for (const item of filtered.body.items) {
      expect(item.openAccess).toBe(false);
      expect(item.issue.venue.type).toBe('conference');
      expect(item.issue.year).toBeGreaterThanOrEqual(2024);
      expect(item.issue.year).toBeLessThanOrEqual(2025);
    }

    const citedCounts = filtered.body.items.map((a: { citationCount: number }) => a.citationCount);
    for (let i = 1; i < citedCounts.length; i++) {
      expect(citedCounts[i - 1]).toBeGreaterThanOrEqual(citedCounts[i]!);
    }

    const oldest = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ sort: 'oldest', venue: 'icdi-proceedings' })
      .expect(200);
    expect(oldest.body.total).toBeGreaterThan(0);
    const oldDates = oldest.body.items.map((a: { publishedAt: string }) =>
      new Date(a.publishedAt).getTime(),
    );
    for (let i = 1; i < oldDates.length; i++) {
      expect(oldDates[i - 1]).toBeLessThanOrEqual(oldDates[i]!);
    }
  });

  it('serves home, venues, issues, subjects, and article details with access flag and view tracking', async () => {
    const homeRes = await request(app.getHttpServer()).get('/api/v1/home').expect(200);
    expect(homeRes.body.recentArticles).toHaveLength(6);
    expect(homeRes.body.mostDownloadedArticles).toHaveLength(6);
    expect(homeRes.body.subjects.length).toBe(5);

    const venuesRes = await request(app.getHttpServer()).get('/api/v1/venues').expect(200);
    expect(venuesRes.body).toHaveLength(6);

    const venueDetail = await request(app.getHttpServer())
      .get(`/api/v1/venues/${venuesRes.body[0].slug}`)
      .expect(200);
    expect(venueDetail.body.issues.length).toBeGreaterThan(0);

    const issueDetail = await request(app.getHttpServer())
      .get(`/api/v1/issues/${venueDetail.body.issues[0].id}`)
      .expect(200);
    expect(issueDetail.body.articles.length).toBeGreaterThan(0);

    await request(app.getHttpServer()).get('/api/v1/subjects').expect(200);

    const restricted = await prisma.article.findFirstOrThrow({
      where: { openAccess: false },
    });
    const beforeView = restricted.viewCount;

    // Guest gets hasAccess=false and increments viewCount
    const guestDetail = await request(app.getHttpServer())
      .get(`/api/v1/articles/${restricted.id}`)
      .expect(200);
    expect(guestDetail.body.hasAccess).toBe(false);
    expect(guestDetail.body.viewCount).toBe(beforeView + 1);
    expect(guestDetail.body.file.storageKey).toBeUndefined();

    // Subscriber gets hasAccess=true
    const subLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.88')
      .send({
        email: 'subscriber@scholarhub.test',
        password: process.env.SEED_PASSWORD || 'ChangeMe123!',
      })
      .expect(200);

    const subDetail = await request(app.getHttpServer())
      .get(`/api/v1/articles/${restricted.id}?countView=false`)
      .set('Authorization', `Bearer ${subLogin.body.accessToken}`)
      .expect(200);
    expect(subDetail.body.hasAccess).toBe(true);
  });
});
