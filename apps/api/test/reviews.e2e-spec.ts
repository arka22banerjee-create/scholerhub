import { rmSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { SubmissionWorkflowService } from '../src/modules/submissions/submission-workflow.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Peer review workflow and blind DTO isolation (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let workflow: SubmissionWorkflowService;

  let authorToken: string;
  let editorToken: string;
  let reviewerToken: string;
  let otherReviewerToken: string;

  let editorVenueId: string;
  let otherVenueId: string;
  let subjectId: string;

  const createdSubmissionIds: string[] = [];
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
    workflow = app.get(SubmissionWorkflowService);

    const password = process.env.SEED_PASSWORD || 'ChangeMe123!';
    const login = async (email: string, ip: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email, password })
        .expect(200);
      return res.body as { accessToken: string; user: { id: string; roles: Array<{ role: string; venueId: string | null }> } };
    };

    const authorLogin = await login('author@scholarhub.test', '198.51.100.160');
    authorToken = authorLogin.accessToken;

    const editorLogin = await login('editor@scholarhub.test', '198.51.100.161');
    editorToken = editorLogin.accessToken;
    editorVenueId = editorLogin.user.roles.find((r) => r.role === 'EDITOR' && r.venueId)!.venueId!;

    const reviewerLogin = await login('reviewer@scholarhub.test', '198.51.100.162');
    reviewerToken = reviewerLogin.accessToken;

    const otherEmail = `other.rev.${Date.now()}@scholarhub.test`;
    createdEmails.push(otherEmail);
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Second Reviewer', email: otherEmail, password: 'Password123!' })
      .expect(201);
    otherReviewerToken = reg.body.accessToken as string;

    const allVenues = await prisma.venue.findMany({ orderBy: { slug: 'asc' } });
    otherVenueId = allVenues.find(
      (v) => !editorLogin.user.roles.some((r) => r.venueId === v.id),
    )!.id;

    const subj = await prisma.subject.findFirstOrThrow({ where: { parentId: { not: null } } });
    subjectId = subj.id;
  });

  afterAll(async () => {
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

  it('scopes editor queue to editor venues, blocks self-review & unassigned reviewers, gates PDF until accept, and hides privateNote/reviewer identity from authors', async () => {
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

    const createForVenue = async (venueId: string, title: string) => {
      const subRes = await request(app.getHttpServer())
        .post('/api/v1/submissions')
        .set('Authorization', `Bearer ${authorToken}`)
        .send({
          venueId,
          title,
          abstract: 'Double-checked submission abstract.',
          subjectIds: [subjectId],
        })
        .expect(201);
      const subId = subRes.body.id as string;
      createdSubmissionIds.push(subId);

      const up = await request(app.getHttpServer())
        .post(`/api/v1/submissions/${subId}/files`)
        .set('Authorization', `Bearer ${authorToken}`)
        .attach('file', validPdf, { filename: 'paper.pdf', contentType: 'application/pdf' })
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

      return subId;
    };

    const assignedSubId = await createForVenue(editorVenueId, 'Assigned Venue Paper');
    const unassignedSubId = await createForVenue(otherVenueId, 'Unassigned Venue Paper');

    // Editor queue contains assigned venue paper but NOT unassigned venue paper
    const queue = await request(app.getHttpServer())
      .get('/api/v1/editor/submissions')
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);
    const queuedIds = queue.body.items.map((s: { id: string }) => s.id);
    expect(queuedIds).toContain(assignedSubId);
    expect(queuedIds).not.toContain(unassignedSubId);

    // Move assigned submission to under_review via workflow service (M3 adds screen endpoint)
    const editorUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'editor@scholarhub.test' },
    });
    await workflow.transition({
      submissionId: assignedSubId,
      actorId: editorUser.id,
      action: 'start_review',
    });

    const dueAt = new Date(Date.now() + 7 * 86400000).toISOString();

    // Self-review blocked (author cannot review own paper; editor cannot review own venue screening)
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${assignedSubId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: 'author@scholarhub.test', dueAt })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${assignedSubId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: 'editor@scholarhub.test', dueAt })
      .expect(403);

    // Editor cannot invite for unassigned venue
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${unassignedSubId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: 'reviewer@scholarhub.test', dueAt })
      .expect(403);

    // Invite reviewer@scholarhub.test + other reviewer (granting REVIEWER to other)
    const inv1 = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${assignedSubId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: 'reviewer@scholarhub.test', dueAt })
      .expect(201);
    const reviewId = inv1.body.id as string;

    const otherEmail = createdEmails[0]!;
    const inv2 = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${assignedSubId}/invitations`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ reviewerEmail: otherEmail, dueAt })
      .expect(201);
    const otherReviewId = inv2.body.id as string;

    // Unassigned reviewer gets 403 on reviewId
    await request(app.getHttpServer())
      .get(`/api/v1/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${otherReviewerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${otherReviewerToken}`)
      .send({ inviteStatus: 'accepted' })
      .expect(403);

    // Reviewer cannot open PDF before accepting (403)
    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${assignedSubId}/versions/1/pdf`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .expect(403);

    // Other reviewer declines -> still cannot open PDF (403)
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${otherReviewId}`)
      .set('Authorization', `Bearer ${otherReviewerToken}`)
      .send({ inviteStatus: 'declined' })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${assignedSubId}/versions/1/pdf`)
      .set('Authorization', `Bearer ${otherReviewerToken}`)
      .expect(403);

    // Assigned reviewer accepts -> now CAN open PDF (200)
    await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ inviteStatus: 'accepted' })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${assignedSubId}/versions/1/pdf`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .expect(200);

    // Assigned reviewer submits review with privateNote
    const completed = await request(app.getHttpServer())
      .patch(`/api/v1/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({
        score: 5,
        comments: 'Clear methodology and solid evaluation.',
        privateNote: 'SECRET_EDITOR_ONLY_NOTE',
        recommendation: 'accept',
        submit: true,
      })
      .expect(200);
    expect(completed.body.inviteStatus).toBe('completed');

    // Author inspects submission -> NEVER receives reviewer identity or privateNote
    const authorView = await request(app.getHttpServer())
      .get(`/api/v1/submissions/${assignedSubId}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);

    const serialized = JSON.stringify(authorView.body);
    expect(serialized).toContain('Clear methodology and solid evaluation.');
    expect(serialized).not.toContain('SECRET_EDITOR_ONLY_NOTE');
    expect(serialized).not.toContain('privateNote');
    expect(serialized).not.toContain('reviewerId');
    expect(serialized).not.toContain('reviewer@scholarhub.test');
    expect(serialized).not.toContain('Riley Reviewer');

    // Editor queue DOES receive reviewer identity and privateNote
    const editorQueueAfter = await request(app.getHttpServer())
      .get('/api/v1/editor/submissions')
      .set('Authorization', `Bearer ${editorToken}`)
      .expect(200);
    const editorItem = editorQueueAfter.body.items.find(
      (s: { id: string }) => s.id === assignedSubId,
    );
    const completedRev = editorItem.versions[0].reviews.find(
      (r: { reviewer: { email: string } }) => r.reviewer.email === 'reviewer@scholarhub.test',
    );
    expect(completedRev.privateNote).toBe('SECRET_EDITOR_ONLY_NOTE');
    expect(completedRev.reviewer.email).toBe('reviewer@scholarhub.test');
  });
});
