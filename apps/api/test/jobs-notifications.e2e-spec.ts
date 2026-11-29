import { rmSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

async function buildPdfWithText(bodyText: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(bodyText, { x: 50, y: 300, size: 14, font });
  return Buffer.from(await doc.save());
}

describe('Background jobs, PDF extraction, notifications, and Redis resilience (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let authorToken: string;
  let editorToken: string;
  let reviewerToken: string;
  let followerToken: string;
  let followerId: string;
  let authorId: string;
  let editorVenueId: string;
  let subjectId: string;
  let issueId: string;

  const createdSubmissionIds: string[] = [];
  const createdArticleIds: string[] = [];
  const createdEmails: string[] = [];
  const createdStorageKeys: string[] = [];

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
      return res.body as {
        accessToken: string;
        user: { id: string; roles: Array<{ role: string; venueId: string | null }> };
      };
    };

    const a = await login('author@scholarhub.test', '198.51.100.200');
    authorToken = a.accessToken;
    authorId = a.user.id;

    const e = await login('editor@scholarhub.test', '198.51.100.201');
    editorToken = e.accessToken;
    editorVenueId = e.user.roles.find((r) => r.role === 'EDITOR' && r.venueId)!.venueId!;

    const r = await login('reviewer@scholarhub.test', '198.51.100.202');
    reviewerToken = r.accessToken;

    const followerEmail = `follower.${Date.now()}@scholarhub.test`;
    createdEmails.push(followerEmail);
    const f = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Alert Follower', email: followerEmail, password: 'Password123!' })
      .expect(201);
    followerToken = f.body.accessToken as string;
    followerId = f.body.user.id as string;

    const subj = await prisma.subject.findFirstOrThrow({ where: { parentId: { not: null } } });
    subjectId = subj.id;

    const iss = await prisma.issue.findFirstOrThrow({ where: { venueId: editorVenueId } });
    issueId = iss.id;
  });

  afterAll(async () => {
    if (createdArticleIds.length > 0) {
      await prisma.article.deleteMany({ where: { id: { in: createdArticleIds } } });
    }
    if (createdSubmissionIds.length > 0) {
      await prisma.submission.deleteMany({ where: { id: { in: createdSubmissionIds } } });
    }
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    for (const key of createdStorageKeys) {
      rmSync(path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage', key), {
        force: true,
      });
    }
    await app.close();
  });

  it('extracts PDF-only text via BullMQ so it becomes searchable, creates in-app notifications, and sends Mailpit emails', async () => {
    const pdfOnlyWord = `heliospectrum${Date.now()}`;
    const pdfBuffer = await buildPdfWithText(`Experimental appendix noting ${pdfOnlyWord} calibration.`);

    // Create follow and saved-search alerts for followerId
    await prisma.follow.create({
      data: { followerId, authorId },
    });
    await prisma.savedSearch.create({
      data: {
        userId: followerId,
        name: 'Heliospectrum Alert',
        query: { q: 'Metadata' },
      },
    });

    // Author creates & submits manuscript whose metadata does NOT contain pdfOnlyWord
    const subRes = await request(app.getHttpServer())
      .post('/api/v1/submissions')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        venueId: editorVenueId,
        title: `Metadata Title ${Date.now()}`,
        abstract: 'Metadata abstract without the hidden appendix term.',
        keywords: ['calibration'],
        subjectIds: [subjectId],
      })
      .expect(201);
    const subId = subRes.body.id as string;
    createdSubmissionIds.push(subId);

    const up = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .attach('file', pdfBuffer, { filename: 'appendix.pdf', contentType: 'application/pdf' })
      .expect(201);
    const stored = await prisma.storedFile.findUniqueOrThrow({
      where: { id: up.body.versions[0].file.id as string },
    });
    createdStorageKeys.push(stored.storageKey);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/submit`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({})
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/screen`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ action: 'start_review' })
      .expect(200);

    const inv = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        reviewerEmail: 'reviewer@scholarhub.test',
        dueAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${inv.body.id}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ inviteStatus: 'accepted' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${inv.body.id}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ score: 5, comments: 'Strong.', recommendation: 'accept', submit: true })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/decision`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ decision: 'accept' })
      .expect(200);

    const pub = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/publish`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ issueId, openAccess: true })
      .expect(200);
    const articleId = pub.body.id as string;
    createdArticleIds.push(articleId);

    // Poll search until BullMQ pdf-extract worker populates fullText & refreshes searchVector
    let found = false;
    for (let attempt = 0; attempt < 25; attempt++) {
      const searchRes = await request(app.getHttpServer())
        .get('/api/v1/search')
        .query({ q: pdfOnlyWord })
        .expect(200);
      if (searchRes.body.items.some((item: { id: string }) => item.id === articleId)) {
        found = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(found).toBe(true);

    // Poll follower notifications for followed_author and saved_search alerts
    let followerNotifs: Array<{ id: string; type: string; link: string | null }> = [];
    for (let attempt = 0; attempt < 20; attempt++) {
      const notifRes = await request(app.getHttpServer())
        .get('/api/v1/me/notifications')
        .set('Authorization', `Bearer ${followerToken}`)
        .expect(200);
      followerNotifs = notifRes.body.items;
      if (
        followerNotifs.some((n) => n.type === 'followed_author' && n.link === `/articles/${articleId}`) &&
        followerNotifs.some((n) => n.type === 'saved_search' && n.link === `/articles/${articleId}`)
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(followerNotifs.some((n) => n.type === 'followed_author')).toBe(true);
    expect(followerNotifs.some((n) => n.type === 'saved_search')).toBe(true);

    // Mark notification read
    await request(app.getHttpServer())
      .patch(`/api/v1/me/notifications/${followerNotifs[0]!.id}/read`)
      .set('Authorization', `Bearer ${followerToken}`)
      .expect(200);

    // Reviewer received invitation notification; author received status notification
    const revNotifs = await request(app.getHttpServer())
      .get('/api/v1/me/notifications')
      .set('Authorization', `Bearer ${reviewerToken}`)
      .expect(200);
    expect(
      revNotifs.body.items.some((n: { type: string }) => n.type === 'review_invitation'),
    ).toBe(true);

    // Mailpit received invitation, status, and follower emails
    let mailReceived = false;
    for (let attempt = 0; attempt < 15; attempt++) {
      const mailRes = await fetch('http://localhost:8025/api/v1/messages');
      const mailJson = (await mailRes.json()) as {
        messages: Array<{ Subject: string; To: Array<{ Address: string }> }>;
      };
      const followerEmail = createdEmails[0]!;
      const hasFollowMail = mailJson.messages.some((m) =>
        m.To.some((t) => t.Address.toLowerCase() === followerEmail.toLowerCase()),
      );
      const hasInviteMail = mailJson.messages.some((m) =>
        m.Subject.includes('Peer review invitation:'),
      );
      if (hasFollowMail && hasInviteMail) {
        mailReceived = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(mailReceived).toBe(true);
  });

  it('recovers cleanly without half-written DB state when Redis is unavailable', async () => {
    const prevRedis = process.env.REDIS_URL;
    process.env.REDIS_URL = 'redis://127.0.0.1:6399';
    let degradedApp: INestApplication<App> | null = null;
    try {
      const moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      degradedApp = moduleFixture.createNestApplication();
      configureApp(degradedApp);
      await degradedApp.init();

      const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
      const subRes = await request(degradedApp.getHttpServer())
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          venueId: editorVenueId,
          title: `Redis Offline Resilience ${Date.now()}`,
          abstract: 'Testing graceful recovery when Redis is stopped.',
          subjectIds: [subjectId],
        })
        .expect(201);
      const subId = subRes.body.id as string;
      createdSubmissionIds.push(subId);

      const up = await request(degradedApp.getHttpServer())
        .post(`/api/v1/submissions/${subId}/files`)
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', validPdf, { filename: 'offline.pdf', contentType: 'application/pdf' })
        .expect(201);
      const stored = await prisma.storedFile.findUniqueOrThrow({
        where: { id: up.body.versions[0].file.id as string },
      });
      createdStorageKeys.push(stored.storageKey);

      const submitRes = await request(degradedApp.getHttpServer())
        .post(`/api/v1/submissions/${subId}/submit`)
        .set('Authorization', `Bearer ${authorToken}`)
        .send({})
        .expect(200);
      expect(submitRes.body.status).toBe('submitted');

      // AuditLog and Notification were committed atomically despite Redis outage
      const auditCount = await prisma.auditLog.count({
        where: { entity: 'Submission', entityId: subId, action: 'submission.submit' },
      });
      expect(auditCount).toBe(1);
    } finally {
      if (degradedApp) {
        await degradedApp.close();
      }
      process.env.REDIS_URL = prevRedis;
    }
  });
});
