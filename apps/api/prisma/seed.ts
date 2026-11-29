import 'dotenv/config';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { extractText } from 'unpdf';
import { PrismaClient, Role, VenueType } from '../src/generated/prisma/client.js';
import { refreshSearchVector } from '../src/modules/search/search-vector.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Refusing to run database seed when NODE_ENV=production');
}

function detUuid(key: string): string {
  const hex = createHash('sha256').update(key).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '4' + hex.slice(13, 16),
    '8' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

const FIRST_NAMES = [
  'Amina', 'Lucas', 'Priya', 'Mateo', 'Mei', 'Henrik', 'Nadia', 'Samuel',
  'Yuki', 'Elena', 'Tariq', 'Claire', 'Rafael', 'Sora', 'Daniel', 'Fatima',
  'Owen', 'Hana', 'Victor', 'Leila',
] as const;

const LAST_NAMES = [
  'Patel', 'Lindqvist', 'Okafor', 'Chen', 'Morales', 'Kowalski', 'Al-Mansoor',
  'Nakamura', 'Bergstrom', 'Silva', 'Haddad', 'Novak', 'Ibrahim', 'Reyes',
  'Sato', 'Keller', 'Mensah', 'Dubois', 'Verma', 'Larsson',
] as const;

const AFFILIATIONS = [
  'Northbridge Institute of Technology',
  'Pacific Coastal University',
  'Midland Center for Quantitative Studies',
  'St. Jude Computational Laboratory',
  'Alpine Climate Research Consortium',
  'Meridian School of Engineering',
  'Redwood Biomedical Observatory',
  'Harborview Polytechnic',
] as const;

const SUBJECT_TREE = [
  {
    name: 'Computer Science',
    children: ['Distributed Systems', 'Machine Learning', 'Information Retrieval'],
  },
  {
    name: 'Life Sciences',
    children: ['Computational Biology', 'Genomic Engineering', 'Neuroinformatics'],
  },
  {
    name: 'Materials & Physics',
    children: ['Condensed Matter', 'Photonics & Optics', 'Nanoscale Catalysis'],
  },
  {
    name: 'Earth & Climate',
    children: ['Atmospheric Modeling', 'Hydrology & Cryosphere', 'Carbon Systems'],
  },
  {
    name: 'Quantitative Methods',
    children: ['Causal Inference', 'Optimization Theory', 'Applied Statistics'],
  },
] as const;

const VENUES: ReadonlyArray<{
  slug: string;
  name: string;
  type: VenueType;
  description: string;
  issuesPerYear: number;
}> = [
  {
    slug: 'journal-computational-systems',
    name: 'Journal of Computational Systems',
    type: VenueType.journal,
    description: 'Peer-reviewed research on scalable algorithms, distributed architectures, and verification.',
    issuesPerYear: 2,
  },
  {
    slug: 'annals-applied-materials',
    name: 'Annals of Applied Materials',
    type: VenueType.journal,
    description: 'Experimental and theoretical studies across condensed matter, catalysis, and photonic devices.',
    issuesPerYear: 2,
  },
  {
    slug: 'review-climate-earth-dynamics',
    name: 'Review of Climate & Earth Dynamics',
    type: VenueType.journal,
    description: 'Quantitative modeling of atmospheric, hydrological, and coupled biosphere processes.',
    issuesPerYear: 2,
  },
  {
    slug: 'frontiers-molecular-informatics',
    name: 'Frontiers in Molecular Informatics',
    type: VenueType.journal,
    description: 'Computational methods in structural biology, genomics, and biomedical data analysis.',
    issuesPerYear: 2,
  },
  {
    slug: 'icdi-proceedings',
    name: 'International Conference on Distributed Intelligence',
    type: VenueType.conference,
    description: 'Annual conference proceedings covering resilient consensus, edge learning, and systems.',
    issuesPerYear: 1,
  },
  {
    slug: 'sbc-symposium',
    name: 'Symposium on Biomedical Computing',
    type: VenueType.conference,
    description: 'Annual symposium on clinical imaging, neural decoding, and reproducible bioinformatics.',
    issuesPerYear: 1,
  },
] as const;

const TITLE_ADJECTIVES = [
  'Adaptive', 'Scalable', 'Probabilistic', 'Robust', 'Hierarchical',
  'Low-Latency', 'Variational', 'Spatiotemporal', 'Deterministic', 'Coupled',
  'Energy-Aware', 'Self-Supervised', 'High-Resolution', 'Cross-Modal', 'Sparse',
] as const;

const TITLE_TOPICS = [
  'Consensus Protocols', 'Graph Representations', 'Bayesian Surrogates',
  'Thermal Transport', 'Radiative Transfer', 'Protein Folding Trajectories',
  'Neural Spike Decoding', 'Stochastic Optimization', 'Subsurface Flow',
  'Quantum Lattice Simulation', 'Document Indexing', 'Microfluidic Mixing',
  'Time-Series Forecasting', 'Photonic Waveguides', 'Spectral Clustering',
] as const;

const TITLE_CONTEXTS = [
  'Under Resource Constraints',
  'Across Heterogeneous Networks',
  'for Multi-Scale Observations',
  'with Bounded Approximation Error',
  'in High-Dimensional Regimes',
  'Using Empirical Benchmarks',
  'for Long-Horizon Prediction',
  'at Continental Scale',
] as const;

const KEYWORDS_POOL = [
  'scalability', 'benchmarking', 'bayesian', 'simulation', 'inference',
  'optimization', 'reproducibility', 'spectral', 'transport', 'indexing',
  'diagnostics', 'modeling', 'architecture', 'calibration', 'telemetry',
] as const;

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function generateArticlePdf(params: {
  title: string;
  authorsLine: string;
  venueLine: string;
  doiSample: string;
  abstract: string;
  body: string;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = 740;
  page.drawText('ScholarHub Preprint & Archive Edition', {
    x: 54,
    y,
    size: 9,
    font: fontRegular,
    color: rgb(0.35, 0.4, 0.48),
  });
  y -= 24;

  for (const line of wrapLines(params.title, 66)) {
    page.drawText(line, { x: 54, y, size: 15, font: fontBold, color: rgb(0.08, 0.1, 0.14) });
    y -= 20;
  }

  y -= 4;
  for (const line of wrapLines(params.authorsLine, 85)) {
    page.drawText(line, { x: 54, y, size: 10, font: fontRegular, color: rgb(0.2, 0.25, 0.3) });
    y -= 14;
  }

  page.drawText(`${params.venueLine}  |  Sample DOI: ${params.doiSample}`, {
    x: 54,
    y,
    size: 9,
    font: fontRegular,
    color: rgb(0.35, 0.4, 0.48),
  });
  y -= 24;

  page.drawText('Abstract', { x: 54, y, size: 11, font: fontBold, color: rgb(0.08, 0.1, 0.14) });
  y -= 15;
  for (const line of wrapLines(params.abstract, 88)) {
    page.drawText(line, { x: 54, y, size: 10, font: fontRegular, color: rgb(0.15, 0.18, 0.22) });
    y -= 13;
  }

  y -= 12;
  page.drawText('1. Introduction & Summary', {
    x: 54,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.08, 0.1, 0.14),
  });
  y -= 15;
  for (const line of wrapLines(params.body, 88)) {
    if (y < 64) break;
    page.drawText(line, { x: 54, y, size: 10, font: fontRegular, color: rgb(0.15, 0.18, 0.22) });
    y -= 13;
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

async function ensureRole(
  prisma: PrismaClient,
  userId: string,
  role: Role,
  venueId: string | null = null,
): Promise<void> {
  const existing = await prisma.userRole.findFirst({
    where: { userId, role, venueId },
  });
  if (!existing) {
    await prisma.userRole.create({
      data: {
        id: detUuid(`role:${userId}:${role}:${venueId ?? 'global'}`),
        userId,
        role,
        venueId,
      },
    });
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to run seed');
  }

  const storageDir = path.resolve(process.cwd(), process.env.STORAGE_DIR || './storage');
  mkdirSync(path.join(storageDir, 'seed'), { recursive: true });

  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const rng = createRng(0x5343484f);
    const seedPassword = process.env.SEED_PASSWORD || 'ChangeMe123!';
    const passwordHash = await argon2.hash(seedPassword, { type: argon2.argon2id });

    // 1. Venues & Issues (2022..2026)
    const venueRecords: Array<{ id: string; slug: string; name: string; type: VenueType }> = [];
    const issueRecords: Array<{ id: string; venueId: string; venueName: string; year: number; volume: number; number: number; publishedAt: Date }> = [];

    for (const v of VENUES) {
      const venueId = detUuid(`venue:${v.slug}`);
      const venue = await prisma.venue.upsert({
        where: { slug: v.slug },
        update: { name: v.name, type: v.type, description: v.description },
        create: { id: venueId, slug: v.slug, name: v.name, type: v.type, description: v.description },
      });
      venueRecords.push({ id: venue.id, slug: venue.slug, name: venue.name, type: venue.type });

      for (let year = 2022; year <= 2026; year++) {
        const volume = year - 2021;
        for (let num = 1; num <= v.issuesPerYear; num++) {
          const issueId = detUuid(`issue:${v.slug}:${volume}:${num}`);
          const month = v.issuesPerYear === 1 ? 8 : num === 1 ? 3 : 9;
          const publishedAt = new Date(Date.UTC(year, month, 15));
          const issue = await prisma.issue.upsert({
            where: { venueId_volume_number: { venueId: venue.id, volume, number: num } },
            update: { year, publishedAt },
            create: { id: issueId, venueId: venue.id, year, volume, number: num, publishedAt },
          });
          issueRecords.push({
            id: issue.id,
            venueId: venue.id,
            venueName: venue.name,
            year,
            volume,
            number: num,
            publishedAt,
          });
        }
      }
    }

    // 2. Demo accounts
    const demoSpecs = [
      { key: 'reader', name: 'Rachel Reader', email: 'reader@scholarhub.test', hasSubscription: false, roles: [Role.READER] },
      { key: 'subscriber', name: 'Sam Subscriber', email: 'subscriber@scholarhub.test', hasSubscription: true, roles: [Role.READER] },
      { key: 'author', name: 'Alex Author', email: 'author@scholarhub.test', hasSubscription: false, roles: [Role.READER, Role.AUTHOR] },
      { key: 'reviewer', name: 'Riley Reviewer', email: 'reviewer@scholarhub.test', hasSubscription: false, roles: [Role.READER, Role.REVIEWER] },
      { key: 'editor', name: 'Elena Editor', email: 'editor@scholarhub.test', hasSubscription: false, roles: [Role.READER] },
      { key: 'admin', name: 'Avery Admin', email: 'admin@scholarhub.test', hasSubscription: false, roles: [Role.READER, Role.ADMIN] },
    ] as const;

    const demoUsers: Record<string, { id: string; name: string; affiliation: string }> = {};
    for (const spec of demoSpecs) {
      const userId = detUuid(`user:${spec.email}`);
      const affiliation = 'ScholarHub Demo University';
      const user = await prisma.user.upsert({
        where: { email: spec.email },
        update: {
          name: spec.name,
          passwordHash,
          affiliation,
          hasSubscription: spec.hasSubscription,
          status: 'active',
        },
        create: {
          id: userId,
          name: spec.name,
          email: spec.email,
          passwordHash,
          affiliation,
          hasSubscription: spec.hasSubscription,
          status: 'active',
        },
      });
      demoUsers[spec.key] = { id: user.id, name: user.name, affiliation };
      for (const role of spec.roles) {
        await ensureRole(prisma, user.id, role, null);
      }
    }

    // Assign demo editor to first 2 venues
    const editorUser = demoUsers['editor']!;
    for (const venue of venueRecords.slice(0, 2)) {
      await ensureRole(prisma, editorUser.id, Role.EDITOR, venue.id);
    }

    // 3. 40 generated author users with no password
    const authorPool: Array<{ id: string; name: string; affiliation: string }> = [];
    for (let i = 1; i <= 40; i++) {
      const first = FIRST_NAMES[(i - 1) % FIRST_NAMES.length]!;
      const last = LAST_NAMES[Math.floor((i - 1) / 2) % LAST_NAMES.length]!;
      const name = `${first} ${last}${i > 20 ? ` ${String.fromCharCode(64 + (i - 20))}.` : ''}`;
      const email = `seed.author.${String(i).padStart(2, '0')}@authors.scholarhub.test`;
      const affiliation = AFFILIATIONS[i % AFFILIATIONS.length]!;
      const userId = detUuid(`user:${email}`);
      const user = await prisma.user.upsert({
        where: { email },
        update: { name, affiliation, passwordHash: null, status: 'active' },
        create: { id: userId, name, email, affiliation, passwordHash: null, status: 'active' },
      });
      await ensureRole(prisma, user.id, Role.AUTHOR, null);
      authorPool.push({ id: user.id, name: user.name, affiliation });
    }

    // 4. 2-level subject tree
    const leafSubjectIds: string[] = [];
    for (const group of SUBJECT_TREE) {
      const parentId = detUuid(`subject:${group.name}`);
      const parent = await prisma.subject.upsert({
        where: { name: group.name },
        update: { parentId: null },
        create: { id: parentId, name: group.name, parentId: null },
      });
      for (const childName of group.children) {
        const childId = detUuid(`subject:${childName}`);
        const child = await prisma.subject.upsert({
          where: { name: childName },
          update: { parentId: parent.id },
          create: { id: childId, name: childName, parentId: parent.id },
        });
        leafSubjectIds.push(child.id);
      }
    }

    // 5. 500 generated articles (~30% restricted, 1-5 authors, PDF each)
    const demoAuthor = demoUsers['author']!;
    const seededArticles: Array<{
      id: string;
      title: string;
      doiSample: string;
      year: number;
      firstAuthorLast: string;
      publishedAt: Date;
    }> = [];

    for (let i = 1; i <= 500; i++) {
      const issue = issueRecords[(i - 1) % issueRecords.length]!;
      const adj = TITLE_ADJECTIVES[(i * 3) % TITLE_ADJECTIVES.length]!;
      const topic = TITLE_TOPICS[(i * 7 + Math.floor(i / 15)) % TITLE_TOPICS.length]!;
      const context = TITLE_CONTEXTS[(i * 5) % TITLE_CONTEXTS.length]!;
      const title = `${adj} ${topic} ${context} (Study #${i})`;

      const kw1 = pick(rng, KEYWORDS_POOL);
      let kw2 = pick(rng, KEYWORDS_POOL);
      if (kw2 === kw1) kw2 = KEYWORDS_POOL[(KEYWORDS_POOL.indexOf(kw1) + 1) % KEYWORDS_POOL.length]!;
      const kw3 = topic.toLowerCase().split(' ')[0]!;
      const keywords = Array.from(new Set([kw1, kw2, kw3]));

      const authorCount = 1 + Math.floor(rng() * 5); // 1 to 5 authors
      const chosenAuthors: Array<{ id: string; name: string; affiliation: string }> = [];
      if (i <= 20) {
        chosenAuthors.push(demoAuthor);
      }
      while (chosenAuthors.length < authorCount) {
        const candidate = pick(rng, authorPool);
        if (!chosenAuthors.some((a) => a.id === candidate.id)) {
          chosenAuthors.push(candidate);
        }
      }

      const openAccess = i % 10 >= 3; // 70% open access, 30% restricted
      const dayOffset = Math.floor(rng() * 20);
      const publishedAt = new Date(issue.publishedAt.getTime() + dayOffset * 86400000);
      const doiSample = `10.0000/scholarhub.${issue.year}.${String(i).padStart(4, '0')}`;
      const abstract =
        `We investigate ${topic.toLowerCase()} ${context.toLowerCase()} using ${adj.toLowerCase()} analytical methods. ` +
        `Experiments across benchmark datasets demonstrate improved stability, measurable throughput gains, and reproducible calibration.`;
      const bodyExcerpt =
        `Section 2 details the experimental design, telemetry pipelines, and numerical validation ` +
        `conducted in collaboration with ${chosenAuthors[0]!.affiliation}. Findings confirm robust convergence across all evaluated regimes.`;

      const storageKey = `seed/article-${String(i).padStart(4, '0')}.pdf`;
      const diskPath = path.join(storageDir, storageKey);
      let pdfBytes: Buffer;
      if (existsSync(diskPath)) {
        pdfBytes = readFileSync(diskPath);
      } else {
        pdfBytes = await generateArticlePdf({
          title,
          authorsLine: chosenAuthors.map((a) => a.name).join(', '),
          venueLine: `${issue.venueName}, Vol. ${issue.volume}, No. ${issue.number} (${issue.year})`,
          doiSample,
          abstract,
          body: bodyExcerpt,
        });
        writeFileSync(diskPath, pdfBytes);
      }
      const extracted = await extractText(new Uint8Array(pdfBytes), { mergePages: true });
      const fullText = (extracted.text ?? '').replace(/\s+/g, ' ').trim() || `${abstract} ${bodyExcerpt}`;
      const checksum = createHash('sha256').update(pdfBytes).digest('hex');

      const fileId = detUuid(`file:${storageKey}`);
      await prisma.storedFile.upsert({
        where: { storageKey },
        update: {
          originalName: `article-${String(i).padStart(4, '0')}.pdf`,
          size: pdfBytes.length,
          mimeType: 'application/pdf',
          checksum,
          uploadedById: chosenAuthors[0]!.id,
        },
        create: {
          id: fileId,
          storageKey,
          originalName: `article-${String(i).padStart(4, '0')}.pdf`,
          size: pdfBytes.length,
          mimeType: 'application/pdf',
          checksum,
          uploadedById: chosenAuthors[0]!.id,
        },
      });

      const primarySubjectId = leafSubjectIds[(i - 1) % leafSubjectIds.length]!;
      const secondarySubjectId = leafSubjectIds[(i + 4) % leafSubjectIds.length]!;
      const subjectConnect = Array.from(new Set([primarySubjectId, secondarySubjectId])).map((id) => ({ id }));

      const articleId = detUuid(`article:${doiSample}`);
      const viewCount = 20 + Math.floor(rng() * 480);
      const downloadCount = Math.floor(viewCount * (0.2 + rng() * 0.5));

      await prisma.article.upsert({
        where: { doiSample },
        update: {
          issueId: issue.id,
          fileId,
          title,
          abstract,
          keywords,
          openAccess,
          publishedAt,
          fullText,
          viewCount,
          downloadCount,
          subjects: { set: subjectConnect },
        },
        create: {
          id: articleId,
          issueId: issue.id,
          fileId,
          title,
          abstract,
          keywords,
          doiSample,
          openAccess,
          publishedAt,
          fullText,
          viewCount,
          downloadCount,
          subjects: { connect: subjectConnect },
        },
      });

      // Deterministic authorships
      await prisma.authorship.deleteMany({ where: { articleId } });
      await prisma.authorship.createMany({
        data: chosenAuthors.map((author, pos) => ({
          id: detUuid(`authorship:${articleId}:${pos}`),
          articleId,
          userId: author.id,
          name: author.name,
          affiliation: author.affiliation,
          position: pos + 1,
        })),
      });

      const firstNameParts = chosenAuthors[0]!.name.split(' ');
      seededArticles.push({
        id: articleId,
        title,
        doiSample,
        year: issue.year,
        firstAuthorLast: firstNameParts[1] ?? firstNameParts[0]!,
        publishedAt,
      });
    }

    // 6. References linking to strictly older seeded articles, then recompute citationCount
    const sorted = [...seededArticles].sort(
      (a, b) => a.publishedAt.getTime() - b.publishedAt.getTime() || a.id.localeCompare(b.id),
    );

    for (let idx = 0; idx < sorted.length; idx++) {
      const current = sorted[idx]!;
      const older = sorted.slice(0, idx).filter((cand) => cand.publishedAt.getTime() < current.publishedAt.getTime());
      await prisma.reference.deleteMany({ where: { articleId: current.id } });
      if (older.length === 0) continue;

      const refCount = Math.min(older.length, 2 + Math.floor(rng() * 4));
      const pickedRefs: typeof older = [];
      for (let r = 0; r < refCount * 3 && pickedRefs.length < refCount; r++) {
        const cand = pick(rng, older);
        if (!pickedRefs.some((x) => x.id === cand.id)) {
          pickedRefs.push(cand);
        }
      }

      if (pickedRefs.length > 0) {
        await prisma.reference.createMany({
          data: pickedRefs.map((cited, pos) => ({
            id: detUuid(`ref:${current.id}:${pos}`),
            articleId: current.id,
            citedArticleId: cited.id,
            rawText: `${cited.firstAuthorLast} (${cited.year}). ${cited.title}. Sample DOI: ${cited.doiSample}.`,
            position: pos + 1,
          })),
        });
      }
    }

    // Recompute citationCount from article_references
    await prisma.$executeRaw`
      UPDATE "Article" AS a
      SET "citationCount" = COALESCE((
        SELECT COUNT(*)::int
        FROM "article_references" r
        WHERE r."citedArticleId" = a.id
      ), 0)
    `;

    // 7. Refresh searchVector for every article
    for (let i = 0; i < seededArticles.length; i += 25) {
      const batch = seededArticles.slice(i, i + 25);
      await Promise.all(batch.map((a) => refreshSearchVector(prisma, a.id)));
    }

    console.log(`Seed complete: ${venueRecords.length} venues, ${issueRecords.length} issues, ${seededArticles.length} articles.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
