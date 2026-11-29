import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Job, Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { extractText } from 'unpdf';
import { Prisma, type VenueType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { STORAGE_SERVICE, type StorageService } from '../files/storage.interface.js';
import { MailService } from '../mail/mail.service.js';
import { refreshSearchVector } from '../search/search-vector.js';

export interface EmailJobPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface PdfExtractJobPayload {
  articleId: string;
}

export interface AlertsJobPayload {
  articleId: string;
}

interface SavedSearchQueryJson {
  q?: string;
  yearFrom?: number;
  yearTo?: number;
  type?: VenueType;
  venue?: string;
  subject?: string;
  openAccess?: boolean;
}

const DEFAULT_JOB_OPTS = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 1000,
  },
  removeOnComplete: 100,
  removeOnFail: 100,
};

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly redisUrl: string;
  private queueRedis: Redis | null = null;
  private workerRedis: Redis | null = null;
  private emailQueue: Queue<EmailJobPayload> | null = null;
  private pdfExtractQueue: Queue<PdfExtractJobPayload> | null = null;
  private alertsQueue: Queue<AlertsJobPayload> | null = null;
  private workers: Worker[] = [];

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {
    this.redisUrl = this.configService.getOrThrow<string>('REDIS_URL');
  }

  onModuleInit(): void {
    this.queueRedis = new Redis(this.redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      connectTimeout: 1500,
      retryStrategy: (times: number) => Math.min(times * 500, 3000),
    });
    this.queueRedis.on('error', (err: Error) => {
      this.logger.debug(`Queue Redis error: ${err.message}`);
    });

    this.workerRedis = new Redis(this.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      connectTimeout: 1500,
      retryStrategy: (times: number) => Math.min(times * 500, 3000),
    });
    this.workerRedis.on('error', (err: Error) => {
      this.logger.debug(`Worker Redis error: ${err.message}`);
    });

    this.emailQueue = new Queue<EmailJobPayload>('email', {
      connection: this.queueRedis,
      defaultJobOptions: DEFAULT_JOB_OPTS,
    });
    this.pdfExtractQueue = new Queue<PdfExtractJobPayload>('pdf-extract', {
      connection: this.queueRedis,
      defaultJobOptions: DEFAULT_JOB_OPTS,
    });
    this.alertsQueue = new Queue<AlertsJobPayload>('alerts', {
      connection: this.queueRedis,
      defaultJobOptions: DEFAULT_JOB_OPTS,
    });

    for (const q of [this.emailQueue, this.pdfExtractQueue, this.alertsQueue]) {
      q.on('error', (err: Error) => {
        this.logger.debug(`Queue "${q.name}" error: ${err.message}`);
      });
    }

    const emailWorker = new Worker<EmailJobPayload>(
      'email',
      async (job: Job<EmailJobPayload>) => {
        await this.mailService.sendNotificationEmail(job.data);
      },
      { connection: this.workerRedis, concurrency: 4 },
    );

    const pdfWorker = new Worker<PdfExtractJobPayload>(
      'pdf-extract',
      async (job: Job<PdfExtractJobPayload>) => {
        await this.extractPdfTextForArticle(job.data.articleId);
      },
      { connection: this.workerRedis, concurrency: 2 },
    );

    const alertsWorker = new Worker<AlertsJobPayload>(
      'alerts',
      async (job: Job<AlertsJobPayload>) => {
        await this.processArticleAlerts(job.data.articleId);
      },
      { connection: this.workerRedis, concurrency: 2 },
    );

    this.workers = [emailWorker, pdfWorker, alertsWorker];
    for (const worker of this.workers) {
      worker.on('error', (err: Error) => {
        this.logger.debug(`Worker "${worker.name}" error: ${err.message}`);
      });
    }

    // Attempt initial non-blocking connection; recover cleanly if Redis is down.
    void this.queueRedis.connect().catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.race([
      Promise.allSettled([
        ...this.workers.map((w) => w.close(true)),
        this.emailQueue?.close(),
        this.pdfExtractQueue?.close(),
        this.alertsQueue?.close(),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
    this.queueRedis?.disconnect();
    this.workerRedis?.disconnect();
  }

  private async ensureQueueReady(): Promise<boolean> {
    if (!this.queueRedis) return false;
    if (this.queueRedis.status === 'ready') return true;
    try {
      await Promise.race([
        this.queueRedis.connect(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Redis connect timeout')), 1000),
        ),
      ]);
      return (this.queueRedis.status as string) === 'ready';
    } catch {
      return false;
    }
  }

  async enqueueEmail(payload: EmailJobPayload, jobId?: string): Promise<boolean> {
    if (!this.emailQueue) return false;
    try {
      await this.ensureQueueReady();
      await this.emailQueue.add('send-email', payload, {
        ...DEFAULT_JOB_OPTS,
        ...(jobId ? { jobId } : {}),
      });
      return true;
    } catch (err) {
      this.logger.warn(
        `Redis unavailable; email job skipped (${payload.subject}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async enqueuePdfExtract(articleId: string): Promise<boolean> {
    if (!this.pdfExtractQueue) return false;
    try {
      await this.ensureQueueReady();
      await this.pdfExtractQueue.add(
        'extract-pdf',
        { articleId },
        {
          ...DEFAULT_JOB_OPTS,
          jobId: `pdf-extract-${articleId}`,
        },
      );
      return true;
    } catch (err) {
      this.logger.warn(
        `Redis unavailable; pdf-extract skipped for ${articleId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async enqueueAlerts(articleId: string): Promise<boolean> {
    if (!this.alertsQueue) return false;
    try {
      await this.ensureQueueReady();
      await this.alertsQueue.add(
        'article-alerts',
        { articleId },
        {
          ...DEFAULT_JOB_OPTS,
          jobId: `alerts-${articleId}`,
        },
      );
      return true;
    } catch (err) {
      this.logger.warn(
        `Redis unavailable; alerts skipped for ${articleId}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async extractPdfTextForArticle(articleId: string): Promise<void> {
    const article = await this.prisma.article.findUnique({
      where: { id: articleId },
      include: {
        file: { select: { storageKey: true } },
      },
    });
    if (!article) return;

    const buffer = await this.storage.readBuffer(article.file.storageKey);
    const extracted = await extractText(new Uint8Array(buffer), { mergePages: true });
    const cleaned = (extracted.text ?? '').replace(/\s+/g, ' ').trim();

    if (cleaned.length > 0) {
      await this.prisma.article.update({
        where: { id: articleId },
        data: { fullText: cleaned },
      });
      await refreshSearchVector(this.prisma, articleId);
    }
  }

  private async ensureNotificationAndEmail(params: {
    userId: string;
    email: string;
    type: string;
    message: string;
    link: string;
    emailSubject: string;
    jobId: string;
  }): Promise<void> {
    const existing = await this.prisma.notification.findFirst({
      where: {
        userId: params.userId,
        type: params.type,
        link: params.link,
      },
      select: { id: true },
    });
    if (existing) return;

    await this.prisma.notification.create({
      data: {
        userId: params.userId,
        type: params.type,
        message: params.message,
        link: params.link,
      },
    });

    await this.enqueueEmail(
      {
        to: params.email,
        subject: params.emailSubject,
        text: params.message,
      },
      params.jobId,
    );
  }

  private async articleMatchesSavedSearch(
    articleId: string,
    query: SavedSearchQueryJson,
  ): Promise<boolean> {
    const conditions: Prisma.Sql[] = [Prisma.sql`a.id = ${articleId}`];
    const q = typeof query.q === 'string' ? query.q.trim() : '';
    if (q.length > 0) {
      conditions.push(Prisma.sql`a."searchVector" @@ websearch_to_tsquery('english', ${q})`);
    }
    if (typeof query.yearFrom === 'number') {
      conditions.push(Prisma.sql`i.year >= ${query.yearFrom}`);
    }
    if (typeof query.yearTo === 'number') {
      conditions.push(Prisma.sql`i.year <= ${query.yearTo}`);
    }
    if (query.type === 'journal' || query.type === 'conference') {
      conditions.push(Prisma.sql`v.type = ${query.type}::"VenueType"`);
    }
    if (typeof query.venue === 'string' && query.venue.trim().length > 0) {
      const venueTerm = query.venue.trim();
      conditions.push(Prisma.sql`(v.slug = ${venueTerm} OR v.id = ${venueTerm})`);
    }
    if (typeof query.openAccess === 'boolean') {
      conditions.push(Prisma.sql`a."openAccess" = ${query.openAccess}`);
    }
    if (typeof query.subject === 'string' && query.subject.trim().length > 0) {
      const subj = await this.prisma.subject.findFirst({
        where: {
          OR: [
            { id: query.subject.trim() },
            { name: { equals: query.subject.trim(), mode: 'insensitive' } },
          ],
        },
        include: { children: { select: { id: true } } },
      });
      if (!subj) return false;
      const subjectIds = [subj.id, ...subj.children.map((c) => c.id)];
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM "_ArticleToSubject" ats WHERE ats."A" = a.id AND ats."B" IN (${Prisma.join(subjectIds)}))`,
      );
    }

    const whereSql = Prisma.join(conditions, ' AND ');
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT a.id
      FROM "Article" a
      JOIN "Issue" i ON i.id = a."issueId"
      JOIN "Venue" v ON v.id = i."venueId"
      WHERE ${whereSql}
      LIMIT 1
    `;
    return rows.length > 0;
  }

  async processArticleAlerts(articleId: string): Promise<void> {
    const article = await this.prisma.article.findUnique({
      where: { id: articleId },
      include: {
        authors: { select: { userId: true, name: true } },
      },
    });
    if (!article) return;

    const link = `/articles/${article.id}`;
    const authorUserIds = article.authors
      .map((a) => a.userId)
      .filter((id): id is string => id !== null);

    // 1. Followed-author alerts
    if (authorUserIds.length > 0) {
      const follows = await this.prisma.follow.findMany({
        where: { authorId: { in: authorUserIds } },
        include: {
          follower: { select: { id: true, email: true, status: true } },
          author: { select: { name: true } },
        },
      });

      for (const follow of follows) {
        if (follow.follower.status !== 'active') continue;
        if (authorUserIds.includes(follow.follower.id)) continue;
        await this.ensureNotificationAndEmail({
          userId: follow.follower.id,
          email: follow.follower.email,
          type: 'followed_author',
          message: `${follow.author.name} published a new article: "${article.title}".`,
          link,
          emailSubject: `New article by ${follow.author.name}`,
          jobId: `email-follow-${article.id}-${follow.follower.id}`,
        });
      }
    }

    // 2. Saved-search alerts
    const savedSearches = await this.prisma.savedSearch.findMany({
      include: {
        user: { select: { id: true, email: true, status: true } },
      },
    });

    for (const saved of savedSearches) {
      if (saved.user.status !== 'active') continue;
      const queryJson =
        saved.query && typeof saved.query === 'object' && !Array.isArray(saved.query)
          ? (saved.query as SavedSearchQueryJson)
          : {};
      const matched = await this.articleMatchesSavedSearch(article.id, queryJson);
      if (!matched) continue;

      await this.ensureNotificationAndEmail({
        userId: saved.user.id,
        email: saved.user.email,
        type: 'saved_search',
        message: `New article matches your saved search "${saved.name}": "${article.title}".`,
        link,
        emailSubject: `Saved search alert: ${saved.name}`,
        jobId: `email-saved-${article.id}-${saved.id}`,
      });
    }
  }
}
