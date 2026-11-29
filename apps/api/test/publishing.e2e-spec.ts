import { rmSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Decisions and publishing with revision round (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let authorToken: string;
  let editorToken: string;
  let reviewerToken: string;
  let editorVenueId: string;
  let subjectId: string;

  const createdSubmissionIds: string[] = [];
  const createdIssueIds: string[] = [];
  const createdArticleIds: string[] = [];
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
        user: { roles: Array<{ role: string; venueId: string | null }> };
      };
    };

    authorToken = (await login('author@scholarhub.test', '198.51.100.180')).accessToken;
    const ed = await login('editor@scholarhub.test', '198.51.100.181');
    editorToken = ed.accessToken;
    editorVenueId = ed.user.roles.find((r) => r.role === 'EDITOR' && r.venueId)!.venueId!;
    reviewerToken = (await login('reviewer@scholarhub.test', '198.51.100.182')).accessToken;

    const subj = await prisma.subject.findFirstOrThrow({ where: { parentId: { not: null } } });
    subjectId = subj.id;
  });

  afterAll(async () => {
    if (createdSubmissionIds.length > 0) {
      await prisma.article.deleteMany({
        where: {
          OR: [
            { id: { in: createdArticleIds } },
            { submissionId: { in: createdSubmissionIds } },
          ],
        },
      });
      await prisma.submission.deleteMany({ where: { id: { in: createdSubmissionIds } } });
    } else if (createdArticleIds.length > 0) {
      await prisma.article.deleteMany({ where: { id: { in: createdArticleIds } } });
    }
    if (createdIssueIds.length > 0) {
      await prisma.issue.deleteMany({ where: { id: { in: createdIssueIds } } });
    }
    for (const key of createdStorageKeys) {
      rmSync(path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage', key), {
        force: true,
      });
    }
    await app.close();
  });

  it('runs draft -> submit -> screen -> review -> revise -> resubmit -> resume -> accept -> issue -> publish -> idempotent 409 -> searchable', async () => {
    const uniqueTerm = `quasarlattice${Date.now()}`;
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

    // 1. Author creates & uploads v1 & submits
    const subRes = await request(app.getHttpServer())
      .post('/api/v1/submissions')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        venueId: editorVenueId,
        title: `End-to-End ${uniqueTerm} Publishing Study`,
        abstract: 'Full pipeline publishing verification.',
        keywords: [uniqueTerm, 'publishing'],
        subjectIds: [subjectId],
      })
      .expect(201);
    const subId = subRes.body.id as string;
    createdSubmissionIds.push(subId);

    const up1 = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .attach('file', validPdf, { filename: 'v1.pdf', contentType: 'application/pdf' })
      .expect(201);
    const f1 = await prisma.storedFile.findUniqueOrThrow({
      where: { id: up1.body.versions[0].file.id as string },
    });
    createdStorageKeys.push(f1.storageKey);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/submit`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({})
      .expect(200);

    // 2. Editor screens -> start_review & invites reviewer
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/screen`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ action: 'start_review' })
      .expect(200);

    const dueAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const inv1 = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: 'reviewer@scholarhub.test', dueAt })
      .expect(201);

    // 3. Reviewer accepts & requests minor revision
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${inv1.body.id}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ inviteStatus: 'accepted' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${inv1.body.id}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({
        score: 3,
        comments: 'Please clarify benchmarks in Section 3.',
        recommendation: 'minor_revision',
        submit: true,
      })
      .expect(200);

    // 4. Editor decides revise
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/decision`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ decision: 'revise', note: 'Address reviewer benchmark comment.' })
      .expect(200);

    // 5. Author uploads v2 & resubmits
    const up2 = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .field('responseNote', 'Added benchmark table in Section 3.')
      .attach('file', validPdf, { filename: 'v2.pdf', contentType: 'application/pdf' })
      .expect(201);
    const f2 = await prisma.storedFile.findUniqueOrThrow({
      where: { id: up2.body.versions[1].file.id as string },
    });
    createdStorageKeys.push(f2.storageKey);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/resubmit`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({})
      .expect(200);

    // 6. Editor resumes -> invites reviewer for v2 -> reviewer accepts & accepts paper
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/resume`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({})
      .expect(200);

    const inv2 = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: 'reviewer@scholarhub.test', dueAt })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${inv2.body.id}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ inviteStatus: 'accepted' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${inv2.body.id}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({
        score: 5,
        comments: 'Revisions fully address all concerns.',
        recommendation: 'accept',
        submit: true,
      })
      .expect(200);

    // 7. Editor accepts -> creates issue -> publishes
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/decision`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ decision: 'accept' })
      .expect(200);

    const issueRes = await request(app.getHttpServer())
      .post('/api/v1/issues')
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        venueId: editorVenueId,
        year: 2026,
        volume: 100 + (Math.floor(Date.now() / 1000) % 800),
        number: 1,
      })
      .expect(201);
    createdIssueIds.push(issueRes.body.id as string);

    const pubRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/publish`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ issueId: issueRes.body.id, openAccess: true })
      .expect(200);
    const articleId = pubRes.body.id as string;
    createdArticleIds.push(articleId);
    expect(pubRes.body.doiSample).toMatch(/^10\.5555\/scholarhub\.2026\.\d{4}$/);

    // Repeating publish must NOT create a second article (409)
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/publish`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ issueId: issueRes.body.id, openAccess: true })
      .expect(409);

    const articlesForSub = await prisma.article.count({ where: { submissionId: subId } });
    expect(articlesForSub).toBe(1);

    // 8. Guest finds newly published article in search
    const searchRes = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: uniqueTerm })
      .expect(200);
    expect(searchRes.body.total).toBe(1);
    expect(searchRes.body.items[0].id).toBe(articleId);
  });
});
