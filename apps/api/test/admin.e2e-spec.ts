import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Admin routes and audit logging (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let readerToken: string;
  let adminToken: string;
  let adminId: string;

  const createdUserIds: string[] = [];
  const createdVenueIds: string[] = [];
  const createdSubjectIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const password = process.env.SEED_PASSWORD || 'ChangeMe123!';
    const readerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.120')
      .send({ email: 'reader@scholarhub.test', password })
      .expect(200);
    readerToken = readerRes.body.accessToken as string;

    const adminRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.121')
      .send({ email: 'admin@scholarhub.test', password })
      .expect(200);
    adminToken = adminRes.body.accessToken as string;
    adminId = adminRes.body.user.id as string;
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdVenueIds.length > 0) {
      await prisma.venue.deleteMany({ where: { id: { in: createdVenueIds } } });
    }
    if (createdSubjectIds.length > 0) {
      await prisma.subject.deleteMany({ where: { id: { in: createdSubjectIds } } });
    }
    await app.close();
  });

  it('rejects guests (401) and non-admins (403) on every admin route', async () => {
    const routes: Array<{ method: 'get' | 'post' | 'patch'; path: string; body?: object }> = [
      { method: 'get', path: '/api/v1/admin/stats' },
      { method: 'get', path: '/api/v1/admin/users' },
      {
        method: 'post',
        path: '/api/v1/admin/users',
        body: { name: 'X', email: 'x@test.local' },
      },
      { method: 'patch', path: `/api/v1/admin/users/${adminId}`, body: { name: 'X' } },
      { method: 'get', path: '/api/v1/admin/venues' },
      {
        method: 'post',
        path: '/api/v1/admin/venues',
        body: { slug: 'x', name: 'X', type: 'journal', description: 'X' },
      },
      {
        method: 'patch',
        path: '/api/v1/admin/venues/00000000-0000-4000-8000-000000000000',
        body: { name: 'X' },
      },
      { method: 'get', path: '/api/v1/admin/subjects' },
      { method: 'post', path: '/api/v1/admin/subjects', body: { name: 'X' } },
      {
        method: 'patch',
        path: '/api/v1/admin/subjects/00000000-0000-4000-8000-000000000000',
        body: { name: 'X' },
      },
    ];

    for (const r of routes) {
      await request(app.getHttpServer())[r.method](r.path).send(r.body).expect(401);
      await request(app.getHttpServer())
        [r.method](r.path)
        .set('Authorization', `Bearer ${readerToken}`)
        .send(r.body)
        .expect(403);
    }
  });

  it('prevents disabling or removing the last admin and writes AuditLog', async () => {
    const statsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(statsRes.body.articles.total).toBeGreaterThanOrEqual(500);
    expect(statsRes.body.venues).toBeGreaterThanOrEqual(6);

    // Disabling last admin -> 409
    const disableRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'disabled' })
      .expect(409);
    expect(disableRes.body.code).toBe('LAST_ADMIN_PROTECTED');

    // Removing ADMIN role from last admin -> 409
    const demoteRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ roles: [{ role: 'READER' }] })
      .expect(409);
    expect(demoteRes.body.code).toBe('LAST_ADMIN_PROTECTED');

    // Create a user via admin
    const email = `admin.created.${Date.now()}@scholarhub.test`;
    const createdUser = await request(app.getHttpServer())
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Created Scholar',
        email,
        hasSubscription: true,
        roles: [{ role: 'READER' }, { role: 'AUTHOR' }],
      })
      .expect(201);
    createdUserIds.push(createdUser.body.id as string);
    expect(createdUser.body.passwordHash).toBeUndefined();
    expect(createdUser.body.hasSubscription).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: { entity: 'User', entityId: createdUser.body.id as string },
    });
    expect(audit?.action).toBe('admin.user.create');
  });

  it('reflects admin venue and subject changes in public pages/APIs', async () => {
    const slug = `admin-venue-${Date.now()}`;
    const venueRes = await request(app.getHttpServer())
      .post('/api/v1/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        slug,
        name: 'Journal of Admin Verification',
        type: 'journal',
        description: 'Created during e2e admin verification.',
      })
      .expect(201);
    createdVenueIds.push(venueRes.body.id as string);

    const publicVenues = await request(app.getHttpServer()).get('/api/v1/venues').expect(200);
    expect(publicVenues.body.some((v: { slug: string }) => v.slug === slug)).toBe(true);

    const subjectName = `Admin Subject ${Date.now()}`;
    const subRes = await request(app.getHttpServer())
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: subjectName })
      .expect(201);
    createdSubjectIds.push(subRes.body.id as string);

    const publicSubjects = await request(app.getHttpServer()).get('/api/v1/subjects').expect(200);
    expect(publicSubjects.body.some((s: { name: string }) => s.name === subjectName)).toBe(true);
  });
});
