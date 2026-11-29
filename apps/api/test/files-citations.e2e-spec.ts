import type { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/common/app.setup.js';
import { FilesService } from '../src/modules/files/files.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('PDF streaming, access matrix, and citations (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let filesService: FilesService;

  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    filesService = app.get(FilesService);

    const password = process.env.SEED_PASSWORD || 'ChangeMe123!';
    const accounts = ['reader', 'subscriber', 'author', 'reviewer', 'editor', 'admin'] as const;
    for (const [idx, role] of accounts.entries()) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `198.51.100.${100 + idx}`)
        .send({ email: `${role}@scholarhub.test`, password })
        .expect(200);
      tokens[role] = res.body.accessToken as string;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('enforces PDF access matrix across every user role on open and restricted articles', async () => {
    const authorUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'author@scholarhub.test' },
    });
    const editorUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'editor@scholarhub.test' },
      include: { roles: true },
    });
    const editorVenueIds = editorUser.roles
      .filter((r) => r.role === 'EDITOR' && r.venueId !== null)
      .map((r) => r.venueId!);

    const openArticle = await prisma.article.findFirstOrThrow({
      where: { openAccess: true },
    });
    const restrictedAuthored = await prisma.article.findFirstOrThrow({
      where: {
        openAccess: false,
        authors: { some: { userId: authorUser.id } },
      },
    });
    const restrictedUnauthoredEditorVenue = await prisma.article.findFirstOrThrow({
      where: {
        openAccess: false,
        authors: { none: { userId: authorUser.id } },
        issue: { venueId: { in: editorVenueIds } },
      },
    });
    const restrictedUnauthoredOtherVenue = await prisma.article.findFirstOrThrow({
      where: {
        openAccess: false,
        authors: { none: { userId: authorUser.id } },
        issue: { venueId: { notIn: editorVenueIds } },
      },
    });

    // Open access: guest and all users succeed
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${openArticle.id}/pdf`)
      .expect(200);

    for (const role of Object.keys(tokens)) {
      await request(app.getHttpServer())
        .get(`/api/v1/articles/${openArticle.id}/pdf`)
        .set('Authorization', `Bearer ${tokens[role]}`)
        .expect(200);
    }

    // Restricted article authored by demo author -> author succeeds, reader/guest/reviewer fail
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedAuthored.id}/pdf`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedAuthored.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['reader']}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedAuthored.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['reviewer']}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedAuthored.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['author']}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedAuthored.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['subscriber']}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedAuthored.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['admin']}`)
      .expect(200);

    // Restricted article in editor's assigned venue -> editor succeeds, unlinked author fails
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedUnauthoredEditorVenue.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['editor']}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedUnauthoredEditorVenue.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['author']}`)
      .expect(403);

    // Restricted article outside editor's assigned venues -> editor fails, subscriber/admin succeed
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedUnauthoredOtherVenue.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['editor']}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedUnauthoredOtherVenue.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['subscriber']}`)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/api/v1/articles/${restrictedUnauthoredOtherVenue.id}/pdf`)
      .set('Authorization', `Bearer ${tokens['admin']}`)
      .expect(200);
  });

  it('streams PDFs with byte-range support and rejects altered or expired tokens', async () => {
    const openArticle = await prisma.article.findFirstOrThrow({
      where: { openAccess: true },
      include: { file: true },
    });
    const beforeDownloads = openArticle.downloadCount;

    const pdfMeta = await request(app.getHttpServer())
      .get(`/api/v1/articles/${openArticle.id}/pdf`)
      .expect(200);
    expect(pdfMeta.body.url).toContain('/api/v1/files/download?token=');
    expect(pdfMeta.body.expiresAt).toEqual(expect.any(String));

    const updatedArticle = await prisma.article.findUniqueOrThrow({
      where: { id: openArticle.id },
    });
    expect(updatedArticle.downloadCount).toBe(beforeDownloads + 1);

    // Full download
    const fullRes = await request(app.getHttpServer())
      .get(pdfMeta.body.url)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(fullRes.headers['content-type']).toContain('application/pdf');
    expect(fullRes.headers['accept-ranges']).toBe('bytes');
    expect((fullRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Byte range request
    const rangeRes = await request(app.getHttpServer())
      .get(pdfMeta.body.url)
      .set('Range', 'bytes=0-99')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(206);
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-99\/\d+$/);
    expect((rangeRes.body as Buffer).length).toBe(100);
    expect((rangeRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Altered token rejected
    const alteredUrl = `${pdfMeta.body.url}tamper`;
    await request(app.getHttpServer()).get(alteredUrl).expect(401);

    // Expired token rejected
    const expiredToken = filesService.signDownloadToken({
      fileId: openArticle.file.id,
      storageKey: openArticle.file.storageKey,
      originalName: openArticle.file.originalName,
      disposition: 'attachment',
      exp: Date.now() - 5000,
    });
    await request(app.getHttpServer())
      .get(`/api/v1/files/download?token=${encodeURIComponent(expiredToken)}`)
      .expect(401);
  });

  it('exports single and bulk citations and rejects >20 ids', async () => {
    const articles = await prisma.article.findMany({ take: 21, select: { id: true } });
    const first = articles[0]!;

    const bib = await request(app.getHttpServer())
      .get(`/api/v1/articles/${first.id}/citation?format=bibtex`)
      .expect(200);
    expect(bib.text).toMatch(/^@(article|inproceedings)\{/);

    const ris = await request(app.getHttpServer())
      .get(`/api/v1/articles/${first.id}/citation?format=ris`)
      .expect(200);
    expect(ris.text).toContain('TY  - ');
    expect(ris.text).toContain('ER  - ');

    const txt = await request(app.getHttpServer())
      .get(`/api/v1/articles/${first.id}/citation?format=text`)
      .expect(200);
    expect(txt.text).toContain('Sample DOI:');

    const bulk = await request(app.getHttpServer())
      .get(`/api/v1/citations?ids=${articles.slice(0, 3).map((a) => a.id).join(',')}&format=bibtex`)
      .expect(200);
    expect(bulk.text.match(/@(article|inproceedings)\{/g)).toHaveLength(3);

    await request(app.getHttpServer())
      .get(`/api/v1/citations?ids=${articles.map((a) => a.id).join(',')}&format=bibtex`)
      .expect(400);
  });
});
