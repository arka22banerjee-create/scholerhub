import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../common/types/auth-user.js';
import { Role } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { refreshSearchVector } from '../search/search-vector.js';
import { SubmissionWorkflowService } from '../submissions/submission-workflow.service.js';
import type {
  CreateIssueDto,
  DecisionSubmissionDto,
  PublishSubmissionDto,
  ScreenSubmissionDto,
} from './dto/editor.dto.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class EditorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: SubmissionWorkflowService,
    private readonly jobsService: JobsService,
  ) {}

  private editorVenueIds(user: AuthUser): string[] {
    return user.roles
      .filter((r) => r.role === Role.EDITOR && r.venueId !== null)
      .map((r) => r.venueId!);
  }

  private async assertSubmissionVenueEditor(user: AuthUser, submissionId: string) {
    if (!UUID_REGEX.test(submissionId)) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: { id: true, venueId: true },
    });
    if (!submission) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }
    if (!this.editorVenueIds(user).includes(submission.venueId)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_VENUE',
        message: 'You are not an editor for this submission venue',
        details: {},
      });
    }
    return submission;
  }

  async listEditorVenues(user: AuthUser) {
    const venueIds = this.editorVenueIds(user);
    if (venueIds.length === 0) return [];
    return this.prisma.venue.findMany({
      where: { id: { in: venueIds } },
      orderBy: { name: 'asc' },
      include: {
        issues: {
          orderBy: [{ year: 'desc' }, { volume: 'desc' }, { number: 'desc' }],
          select: { id: true, year: true, volume: true, number: true, publishedAt: true },
        },
      },
    });
  }

  async createIssue(user: AuthUser, dto: CreateIssueDto) {
    if (!this.editorVenueIds(user).includes(dto.venueId)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_VENUE',
        message: 'You are not an editor for this venue',
        details: {},
      });
    }

    const existing = await this.prisma.issue.findUnique({
      where: {
        venueId_volume_number: {
          venueId: dto.venueId,
          volume: dto.volume,
          number: dto.number,
        },
      },
    });
    if (existing) {
      throw new ConflictException({
        code: 'ISSUE_EXISTS',
        message: 'An issue with this volume and number already exists in this venue',
        details: {},
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const issue = await tx.issue.create({
        data: {
          venueId: dto.venueId,
          year: dto.year,
          volume: dto.volume,
          number: dto.number,
          publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'issue.create',
          entity: 'Issue',
          entityId: issue.id,
          details: { venueId: dto.venueId, year: dto.year, volume: dto.volume, number: dto.number },
        },
      });
      return issue;
    });
  }

  async screen(user: AuthUser, submissionId: string, dto: ScreenSubmissionDto) {
    await this.assertSubmissionVenueEditor(user, submissionId);
    return this.workflow.transition({
      submissionId,
      actorId: user.id,
      action: dto.action,
      note: dto.note,
    });
  }

  async resume(user: AuthUser, submissionId: string, note?: string) {
    await this.assertSubmissionVenueEditor(user, submissionId);
    return this.workflow.transition({
      submissionId,
      actorId: user.id,
      action: 'resume',
      note,
    });
  }

  async decision(user: AuthUser, submissionId: string, dto: DecisionSubmissionDto) {
    await this.assertSubmissionVenueEditor(user, submissionId);
    return this.workflow.transition({
      submissionId,
      actorId: user.id,
      action: dto.decision,
      note: dto.note,
    });
  }

  async publish(user: AuthUser, submissionId: string, dto: PublishSubmissionDto) {
    const subMeta = await this.assertSubmissionVenueEditor(user, submissionId);

    const issue = await this.prisma.issue.findUnique({
      where: { id: dto.issueId },
      select: { id: true, venueId: true, year: true, publishedAt: true },
    });
    if (!issue) {
      throw new NotFoundException({
        code: 'ISSUE_NOT_FOUND',
        message: 'Target issue not found',
        details: { issueId: dto.issueId },
      });
    }
    if (issue.venueId !== subMeta.venueId) {
      throw new BadRequestException({
        code: 'ISSUE_VENUE_MISMATCH',
        message: 'Issue does not belong to the submission venue',
        details: {},
      });
    }

    let createdArticleId = '';
    await this.workflow.transition({
      submissionId,
      actorId: user.id,
      action: 'publish',
      afterTransition: async (tx) => {
        const alreadyPublished = await tx.article.findUnique({
          where: { submissionId },
          select: { id: true },
        });
        if (alreadyPublished) {
          throw new ConflictException({
            code: 'ALREADY_PUBLISHED',
            message: 'Submission has already been published',
            details: { articleId: alreadyPublished.id },
          });
        }

        const fullSub = await tx.submission.findUniqueOrThrow({
          where: { id: submissionId },
          include: {
            subjects: { select: { id: true } },
            versions: {
              orderBy: { number: 'desc' },
              take: 1,
              select: { fileId: true },
            },
          },
        });
        const latestFileId = fullSub.versions[0]?.fileId;
        if (!latestFileId) {
          throw new ConflictException({
            code: 'MISSING_SUBMISSION_VERSION',
            message: 'Cannot publish a submission without a PDF file',
            details: {},
          });
        }

        const now = new Date();
        const year = issue.year || now.getUTCFullYear();
        const prefix = `10.5555/scholarhub.${year}.`;
        const latestInYear = await tx.article.findFirst({
          where: { doiSample: { startsWith: prefix } },
          orderBy: { doiSample: 'desc' },
          select: { doiSample: true },
        });
        const prevSeq = latestInYear
          ? Number.parseInt(latestInYear.doiSample.slice(prefix.length), 10) || 0
          : 0;
        const nextSeq = String(prevSeq + 1).padStart(4, '0');
        const doiSample = `${prefix}${nextSeq}`;

        const article = await tx.article.create({
          data: {
            submissionId,
            issueId: issue.id,
            fileId: latestFileId,
            title: fullSub.title,
            abstract: fullSub.abstract,
            keywords: fullSub.keywords,
            doiSample,
            openAccess: dto.openAccess,
            publishedAt: now,
            subjects: {
              connect: fullSub.subjects.map((s) => ({ id: s.id })),
            },
          },
          select: { id: true },
        });
        createdArticleId = article.id;

        await tx.authorship.updateMany({
          where: { submissionId },
          data: { articleId: article.id },
        });

        if (!issue.publishedAt) {
          await tx.issue.update({
            where: { id: issue.id },
            data: { publishedAt: now },
          });
        }

        await refreshSearchVector(tx, article.id);
      },
    });

    const article = await this.prisma.article.findUniqueOrThrow({
      where: { id: createdArticleId },
      select: {
        id: true,
        submissionId: true,
        issueId: true,
        title: true,
        doiSample: true,
        openAccess: true,
        publishedAt: true,
      },
    });

    // Enqueue background PDF text extraction and follower/saved-search alerts after commit.
    await this.jobsService.enqueuePdfExtract(article.id);
    await this.jobsService.enqueueAlerts(article.id);

    return article;
  }
}
