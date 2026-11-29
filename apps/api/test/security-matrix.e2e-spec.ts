import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Security pass, permission matrix, and DELETE /me (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let readerToken: string;
  let editorToken: string;
  let adminToken: string;
  const createdUserIds: string[] = [];
  const createdArticleIds: string[] = [];
  const createdFileIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const password = process.env.SEED_PASSWORD || 'ChangeMe123!';
    const login = async (email: string, ip: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email, password })
        .expect(200);
      return res.body.accessToken as string;
    };

    readerToken = await login('reader@scholarhub.test', '198.51.100.220');
    editorToken = await login('editor@scholarhub.test', '198.51.100.221');
    adminToken = await login('admin@scholarhub.test', '198.51.100.222');
  });

  afterAll(async () => {
    if (createdArticleIds.length > 0) {
      await prisma.article.deleteMany({ where: { id: { in: createdArticleIds } } });
    }
    if (createdFileIds.length > 0) {
      await prisma.storedFile.deleteMany({ where: { id: { in: createdFileIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await app.close();
  });

  it('enforces CORS, security headers, and permission matrix across every protected route', async () => {
    // CORS & helmet headers
    const corsAllowed = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000')
      .expect(200);
    expect(corsAllowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(corsAllowed.headers['x-content-type-options']).toBe('nosniff');
    expect(corsAllowed.headers['x-frame-options']).toBe('SAMEORIGIN');

    const corsDisallowed = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com')
      .expect(200);
    expect(corsDisallowed.headers['access-control-allow-origin']).toBeUndefined();

    const fakeUuid = '00000000-0000-4000-8000-000000000000';
    const protectedEndpoints: Array<{
      method: 'get' | 'post' | 'patch' | 'delete';
      path: string;
      blockedToken: string;
      expectedStatusForBlocked: number;
      body?: object;
    }> = [
      { method: 'get', path: '/api/v1/me', blockedToken: '', expectedStatusForBlocked: 401 },
      { method: 'patch', path: '/api/v1/me', blockedToken: '', expectedStatusForBlocked: 401, body: {} },
      { method: 'delete', path: '/api/v1/me', blockedToken: '', expectedStatusForBlocked: 401 },
      { method: 'get', path: '/api/v1/me/lists', blockedToken: '', expectedStatusForBlocked: 401 },
      { method: 'get', path: '/api/v1/me/searches', blockedToken: '', expectedStatusForBlocked: 401 },
      { method: 'get', path: '/api/v1/me/follows', blockedToken: '', expectedStatusForBlocked: 401 },
      { method: 'get', path: '/api/v1/me/notifications', blockedToken: '', expectedStatusForBlocked: 401 },
      { method: 'get', path: '/api/v1/submissions', blockedToken: readerToken, expectedStatusForBlocked: 403 },
      { method: 'get', path: '/api/v1/reviews', blockedToken: readerToken, expectedStatusForBlocked: 403 },
      { method: 'get', path: '/api/v1/editor/submissions', blockedToken: readerToken, expectedStatusForBlocked: 403 },
      { method: 'get', path: '/api/v1/editor/venues', blockedToken: readerToken, expectedStatusForBlocked: 403 },
      { method: 'post', path: `/api/v1/submissions/${fakeUuid}/screen`, blockedToken: readerToken, expectedStatusForBlocked: 403, body: { action: 'start_review' } },
      { method: 'post', path: `/api/v1/submissions/${fakeUuid}/decision`, blockedToken: readerToken, expectedStatusForBlocked: 403, body: { decision: 'accept' } },
      { method: 'post', path: `/api/v1/submissions/${fakeUuid}/publish`, blockedToken: readerToken, expectedStatusForBlocked: 403, body: { issueId: fakeUuid, openAccess: true } },
      { method: 'get', path: '/api/v1/admin/stats', blockedToken: editorToken, expectedStatusForBlocked: 403 },
      { method: 'get', path: '/api/v1/admin/users', blockedToken: editorToken, expectedStatusForBlocked: 403 },
      { method: 'get', path: '/api/v1/admin/venues', blockedToken: editorToken, expectedStatusForBlocked: 403 },
      { method: 'get', path: '/api/v1/admin/subjects', blockedToken: editorToken, expectedStatusForBlocked: 403 },
    ];

    for (const ep of protectedEndpoints) {
      await request(app.getHttpServer())[ep.method](ep.path).send(ep.body).expect(401);
      if (ep.blockedToken) {
        await request(app.getHttpServer())
          [ep.method](ep.path)
          .set('Authorization', `Bearer ${ep.blockedToken}`)
          .send(ep.body)
          .expect(ep.expectedStatusForBlocked);
      }
    }
  });

  it('anonymises user on DELETE /me, keeps published authorship names, revokes tokens, and blocks deleting last admin', async () => {
    // Last admin cannot delete self
    const adminDel = await request(app.getHttpServer())
      .delete('/api/v1/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    expect(adminDel.body.code).toBe('LAST_ADMIN_PROTECTED');

    // Register disposable user and attach a published article authorship
    const email = `self.del.${Date.now()}@scholarhub.test`;
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Dr. Keep Name', email, password: 'Password123!' })
      .expect(201);

    const userId = reg.body.user.id as string;
    const accessToken = reg.body.accessToken as string;
    const setCookie = reg.headers['set-cookie'] as string[] | string | undefined;
    const rawCookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie ?? '').split(';')[0] ?? '';
    createdUserIds.push(userId);

    const issue = await prisma.issue.findFirstOrThrow();
    const file = await prisma.storedFile.create({
      data: {
        storageKey: `test/del-${Date.now()}.pdf`,
        originalName: 'del.pdf',
        size: 10,
        mimeType: 'application/pdf',
        checksum: 'abc',
      },
    });
    createdFileIds.push(file.id);

    const article = await prisma.article.create({
      data: {
        issueId: issue.id,
        fileId: file.id,
        title: 'Published Paper Before Account Deletion',
        abstract: 'Abstract',
        keywords: ['privacy'],
        doiSample: `10.0000/test.del.${Date.now()}`,
        openAccess: true,
        publishedAt: new Date(),
        authors: {
          create: [{ userId, name: 'Dr. Keep Name', affiliation: 'Test Univ', position: 1 }],
        },
      },
      include: { authors: true },
    });
    createdArticleIds.push(article.id);

    // Delete self
    await request(app.getHttpServer())
      .delete('/api/v1/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    // Tokens are revoked & login fails
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', 'scholarhub')
      .set('Cookie', rawCookie)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.223')
      .send({ email, password: 'Password123!' })
      .expect(401);

    // User row is anonymised, while published authorship name is kept
    const deletedUser = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(deletedUser.status).toBe('deleted');
    expect(deletedUser.name).toBe('Deleted User');
    expect(deletedUser.passwordHash).toBeNull();
    expect(deletedUser.email).toContain('anonymised.invalid');

    const authorship = await prisma.authorship.findFirstOrThrow({
      where: { articleId: article.id },
    });
    expect(authorship.name).toBe('Dr. Keep Name');
  });
});
