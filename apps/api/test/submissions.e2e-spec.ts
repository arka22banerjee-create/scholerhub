import { rmSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Submissions API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let authorToken: string;
  let otherAuthorToken: string;
  let venueId: string;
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

    const password = process.env.SEED_PASSWORD || 'ChangeMe123!';
    const authorRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.140')
      .send({ email: 'author@scholarhub.test', password })
      .expect(200);
    authorToken = authorRes.body.accessToken as string;

    const otherEmail = `other.author.${Date.now()}@scholarhub.test`;
    createdEmails.push(otherEmail);
    const otherRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Other Author', email: otherEmail, password: 'Password123!' })
      .expect(201);
    otherAuthorToken = otherRes.body.accessToken as string;

    const venue = await prisma.venue.findFirstOrThrow();
    venueId = venue.id;
    const subject = await prisma.subject.findFirstOrThrow({ where: { parentId: { not: null } } });
    subjectId = subject.id;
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

  it('rejects non-PDF, renamed PDF, and over-20MB uploads, and blocks cross-user access', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/submissions')
      .set('Authorization', `Bearer ${authorToken}`)
      .send({
        venueId,
        title: 'Phase 2 Draft Submission',
        abstract: 'Testing submission draft validation and ownership.',
        keywords: ['workflow', 'testing'],
        subjectIds: [subjectId],
      })
      .expect(201);

    const subId = createRes.body.id as string;
    createdSubmissionIds.push(subId);

    // Another user cannot read, edit, upload, submit, or withdraw
    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subId}`)
      .set('Authorization', `Bearer ${otherAuthorToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/submissions/${subId}`)
      .set('Authorization', `Bearer ${otherAuthorToken}`)
      .send({ title: 'Hijacked' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/submit`)
      .set('Authorization', `Bearer ${otherAuthorToken}`)
      .send({})
      .expect(403);

    // Non-PDF MIME rejected
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .attach('file', Buffer.from('plain text content'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      })
      .expect(400);

    // Renamed file claiming application/pdf without %PDF- magic bytes rejected
    const renamedRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .attach('file', Buffer.from('MZ fake executable renamed as pdf'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    expect(renamedRes.body.code).toBe('INVALID_PDF_SIGNATURE');

    // Over 20 MB rejected
    const oversized = Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      Buffer.alloc(20 * 1024 * 1024 + 64, 0x20),
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .attach('file', oversized, {
        filename: 'too-big.pdf',
        contentType: 'application/pdf',
      })
      .expect(413);

    // Valid PDF succeeds and creates version 1
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const uploadRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/files`)
      .set('Authorization', `Bearer ${authorToken}`)
      .attach('file', validPdf, {
        filename: 'manuscript.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    expect(uploadRes.body.versions).toHaveLength(1);
    expect(uploadRes.body.versions[0].number).toBe(1);
    expect(uploadRes.body.versions[0].file.storageKey).toBeUndefined();

    const stored = await prisma.storedFile.findUniqueOrThrow({
      where: { id: uploadRes.body.versions[0].file.id as string },
    });
    createdStorageKeys.push(stored.storageKey);

    // Other user cannot open version PDF; owner can
    await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subId}/versions/1/pdf`)
      .set('Authorization', `Bearer ${otherAuthorToken}`)
      .expect(403);

    const ownerPdf = await request(app.getHttpServer())
      .get(`/api/v1/submissions/${subId}/versions/1/pdf`)
      .set('Authorization', `Bearer ${authorToken}`)
      .expect(200);
    expect(ownerPdf.body.url).toContain('/api/v1/files/download?token=');

    // Submit -> status becomes submitted and AuditLog timeline records both events
    const submitRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/submit`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ note: 'Ready for review' })
      .expect(200);
    expect(submitRes.body.status).toBe('submitted');
    expect(submitRes.body.timeline.map((t: { action: string }) => t.action)).toEqual([
      'submission.create_draft',
      'submission.submit',
    ]);

    // Editing after submit fails with 409
    await request(app.getHttpServer())
      .patch(`/api/v1/submissions/${subId}`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({ title: 'Too Late' })
      .expect(409);

    // Withdraw succeeds
    const withdrawRes = await request(app.getHttpServer())
      .post(`/api/v1/submissions/${subId}/withdraw`)
      .set('Authorization', `Bearer ${authorToken}`)
      .send({})
      .expect(200);
    expect(withdrawRes.body.status).toBe('withdrawn');
  });
});
