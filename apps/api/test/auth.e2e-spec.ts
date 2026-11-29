import { Controller, Get, type INestApplication, Param, UseGuards } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { Roles, VenueScope } from '../src/common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../src/common/guards/roles.guard.js';
import { Role } from '../src/generated/prisma/enums.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

@Controller('test-rbac')
@UseGuards(JwtAuthGuard, RolesGuard)
class TestRbacController {
  @Get('admin')
  @Roles(Role.ADMIN)
  adminOnly() {
    return { ok: 'admin' };
  }

  @Get('venues/:venueId/editor')
  @Roles(Role.EDITOR)
  @VenueScope('venueId')
  editorForVenue(@Param('venueId') venueId: string) {
    return { ok: 'editor', venueId };
  }
}

function extractCookie(setCookieHeader: string[] | string | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const refresh = list.find((c) => c.startsWith('refresh_token='));
  if (!refresh) return '';
  return refresh.split(';')[0] ?? '';
}

describe('Auth and roles (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestRbacController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await app.close();
  });

  it('registers, rejects duplicate email and weak passwords, and updates /me', async () => {
    const email = `e2e.reg.${Date.now()}@scholarhub.test`;
    createdEmails.push(email);

    // Validation failure (< 8 chars)
    const badReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Test User', email, password: 'short' })
      .expect(400);
    expect(badReg.body.code).toBe('VALIDATION_ERROR');
    expect(badReg.body.details).toBeDefined();

    // Success
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Alice Test', email, password: 'Password123!', affiliation: 'MIT' })
      .expect(201);

    expect(reg.body.accessToken).toEqual(expect.any(String));
    expect(reg.body.user.email).toBe(email);
    expect(reg.body.user.passwordHash).toBeUndefined();
    expect(reg.body.user.roles.map((r: { role: string }) => r.role).sort()).toEqual([
      'AUTHOR',
      'READER',
    ]);
    expect(reg.headers['x-content-type-options']).toBe('nosniff');

    // Duplicate email -> 409
    const dup = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Alice Test', email, password: 'Password123!' })
      .expect(409);
    expect(dup.body.code).toBe('EMAIL_ALREADY_REGISTERED');

    // /me without token -> 401
    await request(app.getHttpServer()).get('/api/v1/me').expect(401);

    // /me with token -> 200
    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe(email);
    expect(me.body.passwordHash).toBeUndefined();

    // PATCH /me -> updates profile
    const updated = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .send({ name: 'Alice Updated', bio: 'Researcher' })
      .expect(200);
    expect(updated.body.name).toBe('Alice Updated');
    expect(updated.body.bio).toBe('Researcher');
  });

  it('handles refresh rotation, CSRF header enforcement, reuse detection, and logout', async () => {
    const email = `e2e.rot.${Date.now()}@scholarhub.test`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Rot User', email, password: 'Password123!' })
      .expect(201);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.10')
      .send({ email, password: 'Password123!' })
      .expect(200);

    const cookie1 = extractCookie(loginRes.headers['set-cookie']);
    expect(cookie1).toContain('refresh_token=');

    // Missing CSRF header -> 403
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie1)
      .expect(403);

    // Valid rotation
    const refresh1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', 'scholarhub')
      .set('Cookie', cookie1)
      .expect(200);
    const cookie2 = extractCookie(refresh1.headers['set-cookie']);
    expect(cookie2).toContain('refresh_token=');
    expect(cookie2).not.toBe(cookie1);

    // Reuse of cookie1 -> 401 and revokes cookie2!
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', 'scholarhub')
      .set('Cookie', cookie1)
      .expect(401);
    expect(reuseRes.body.code).toBe('TOKEN_REUSE_DETECTED');

    // cookie2 must now also be revoked
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', 'scholarhub')
      .set('Cookie', cookie2)
      .expect(401);

    // Fresh login + logout revokes cookie
    const loginRes2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.11')
      .send({ email, password: 'Password123!' })
      .expect(200);
    const cookie3 = extractCookie(loginRes2.headers['set-cookie']);

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('X-Requested-With', 'scholarhub')
      .set('Cookie', cookie3)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', 'scholarhub')
      .set('Cookie', cookie3)
      .expect(401);
  });

  it('sends password reset email to Mailpit and accepts single-use token', async () => {
    const email = `e2e.reset.${Date.now()}@scholarhub.test`;
    createdEmails.push(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Reset User', email, password: 'OldPassword123!' })
      .expect(201);

    // Unknown and known emails return identical response
    const unknownRes = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .set('X-Forwarded-For', '198.51.100.20')
      .send({ email: 'nobody.here@scholarhub.test' })
      .expect(200);

    const knownRes = await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .set('X-Forwarded-For', '198.51.100.21')
      .send({ email })
      .expect(200);

    expect(knownRes.body).toEqual(unknownRes.body);

    // Fetch email from Mailpit API
    const listRes = await fetch('http://localhost:8025/api/v1/messages');
    expect(listRes.ok).toBe(true);
    const listJson = (await listRes.json()) as {
      messages: Array<{ ID: string; To: Array<{ Address: string }> }>;
    };
    const mailItem = listJson.messages.find((m) =>
      m.To.some((to) => to.Address.toLowerCase() === email.toLowerCase()),
    );
    expect(mailItem).toBeDefined();

    const detailRes = await fetch(`http://localhost:8025/api/v1/message/${mailItem!.ID}`);
    const detailJson = (await detailRes.json()) as { Text: string };
    const tokenMatch = detailJson.Text.match(/token=([^\s]+)/);
    expect(tokenMatch?.[1]).toBeDefined();
    const resetToken = decodeURIComponent(tokenMatch![1]!);

    // Reset password succeeds once
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .set('X-Forwarded-For', '198.51.100.22')
      .send({ token: resetToken, password: 'NewPassword456!' })
      .expect(200);

    // Reusing reset token fails
    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .set('X-Forwarded-For', '198.51.100.23')
      .send({ token: resetToken, password: 'AnotherPassword789!' })
      .expect(400);

    // Old password fails, new password works
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.24')
      .send({ email, password: 'OldPassword123!' })
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.25')
      .send({ email, password: 'NewPassword456!' })
      .expect(200);
  });

  it('enforces roles and venue scope, disabled accounts, and rate limits', async () => {
    const seedPassword = process.env.SEED_PASSWORD || 'ChangeMe123!';

    const readerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.30')
      .send({ email: 'reader@scholarhub.test', password: seedPassword })
      .expect(200);

    const editorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.31')
      .send({ email: 'editor@scholarhub.test', password: seedPassword })
      .expect(200);

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.32')
      .send({ email: 'admin@scholarhub.test', password: seedPassword })
      .expect(200);

    const venues = await prisma.venue.findMany({ orderBy: { slug: 'asc' } });
    const editorRoleVenue = editorLogin.body.user.roles.find(
      (r: { role: string; venueId: string | null }) => r.role === 'EDITOR' && r.venueId,
    ) as { venueId: string };
    const unassignedVenue = venues.find(
      (v) =>
        !editorLogin.body.user.roles.some(
          (r: { role: string; venueId: string | null }) => r.venueId === v.id,
        ),
    )!;

    // No token -> 401
    await request(app.getHttpServer()).get('/api/v1/test-rbac/admin').expect(401);

    // Wrong role -> 403
    await request(app.getHttpServer())
      .get('/api/v1/test-rbac/admin')
      .set('Authorization', `Bearer ${readerLogin.body.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/test-rbac/venues/${editorRoleVenue.venueId}/editor`)
      .set('Authorization', `Bearer ${readerLogin.body.accessToken}`)
      .expect(403);

    // Editor allowed on assigned venue, 403 on unassigned venue
    await request(app.getHttpServer())
      .get(`/api/v1/test-rbac/venues/${editorRoleVenue.venueId}/editor`)
      .set('Authorization', `Bearer ${editorLogin.body.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/test-rbac/venues/${unassignedVenue.id}/editor`)
      .set('Authorization', `Bearer ${editorLogin.body.accessToken}`)
      .expect(403);

    // Admin allowed on admin route
    await request(app.getHttpServer())
      .get('/api/v1/test-rbac/admin')
      .set('Authorization', `Bearer ${adminLogin.body.accessToken}`)
      .expect(200);

    // Disabled account rejected
    const disabledEmail = `e2e.disabled.${Date.now()}@scholarhub.test`;
    createdEmails.push(disabledEmail);
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Disabled User', email: disabledEmail, password: 'Password123!' })
      .expect(201);
    await prisma.user.update({
      where: { email: disabledEmail },
      data: { status: 'disabled' },
    });
    const disabledRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.33')
      .send({ email: disabledEmail, password: 'Password123!' })
      .expect(403);
    expect(disabledRes.body.code).toBe('ACCOUNT_DISABLED');

    // Rate limit 5/min per IP on login
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.99')
        .send({ email: 'reader@scholarhub.test', password: 'wrong-password' })
        .expect(401);
    }
    const throttled = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.99')
      .send({ email: 'reader@scholarhub.test', password: 'wrong-password' })
      .expect(429);
    expect(throttled.body.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
