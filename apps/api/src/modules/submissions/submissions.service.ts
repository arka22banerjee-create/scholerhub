import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../common/types/auth-user.js';
import { InviteStatus, Role, SubmissionStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { FilesService } from '../files/files.service.js';
import type {
  CreateSubmissionDto,
  SubmissionAuthorInputDto,
  UpdateSubmissionDto,
} from './dto/submission.dto.js';
import { SubmissionWorkflowService } from './submission-workflow.service.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuthorSafeSubmissionDto {
  id: string;
  venueId: string;
  title: string;
  abstract: string;
  keywords: string[];
  status: SubmissionStatus;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  venue: { id: string; slug: string; name: string; type: string };
  authors: Array<{
    id: string;
    userId: string | null;
    name: string;
    affiliation: string | null;
    position: number;
  }>;
  subjects: Array<{ id: string; name: string; parentId: string | null }>;
  versions: Array<{
    id: string;
    number: number;
    responseNote: string | null;
    submittedAt: Date | null;
    createdAt: Date;
    file: { id: string; originalName: string; size: number; mimeType: string };
    reviews: Array<{
      id: string;
      score: number | null;
      comments: string | null;
      recommendation: string | null;
      completedAt: Date | null;
    }>;
  }>;
  timeline: Array<{
    id: string;
    action: string;
    details: unknown;
    createdAt: Date;
  }>;
}

@Injectable()
export class SubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: SubmissionWorkflowService,
    private readonly filesService: FilesService,
  ) {}

  private async verifyReferences(venueId?: string, subjectIds?: string[]) {
    if (venueId) {
      const venue = await this.prisma.venue.findUnique({ where: { id: venueId }, select: { id: true } });
      if (!venue) {
        throw new BadRequestException({
          code: 'VENUE_NOT_FOUND',
          message: 'Selected venue does not exist',
          details: { venueId },
        });
      }
    }
    if (subjectIds && subjectIds.length > 0) {
      const uniqueIds = Array.from(new Set(subjectIds));
      const count = await this.prisma.subject.count({ where: { id: { in: uniqueIds } } });
      if (count !== uniqueIds.length) {
        throw new BadRequestException({
          code: 'SUBJECT_NOT_FOUND',
          message: 'One or more selected subjects do not exist',
          details: {},
        });
      }
    }
  }

  private normalizeAuthors(
    authors: SubmissionAuthorInputDto[] | undefined,
    fallbackUser: AuthUser,
  ) {
    const list =
      authors && authors.length > 0
        ? authors
        : [{ name: fallbackUser.name, affiliation: undefined, userId: fallbackUser.id }];
    return list.map((a, idx) => ({
      name: a.name.trim(),
      affiliation: a.affiliation?.trim() || null,
      userId: a.userId ?? (idx === 0 && a.name.trim() === fallbackUser.name ? fallbackUser.id : null),
      position: idx + 1,
    }));
  }

  private async loadAuthorSafeDetail(submissionId: string): Promise<AuthorSafeSubmissionDto> {
    const [submission, logs] = await Promise.all([
      this.prisma.submission.findUnique({
        where: { id: submissionId },
        include: {
          venue: { select: { id: true, slug: true, name: true, type: true } },
          authors: {
            orderBy: { position: 'asc' },
            select: { id: true, userId: true, name: true, affiliation: true, position: true },
          },
          subjects: {
            orderBy: { name: 'asc' },
            select: { id: true, name: true, parentId: true },
          },
          versions: {
            orderBy: { number: 'asc' },
            select: {
              id: true,
              number: true,
              responseNote: true,
              submittedAt: true,
              createdAt: true,
              file: {
                select: { id: true, originalName: true, size: true, mimeType: true },
              },
              reviews: {
                where: { inviteStatus: InviteStatus.completed },
                orderBy: { completedAt: 'asc' },
                select: {
                  id: true,
                  score: true,
                  comments: true,
                  recommendation: true,
                  completedAt: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.auditLog.findMany({
        where: {
          entity: 'Submission',
          entityId: submissionId,
          action: { startsWith: 'submission.' },
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, action: true, details: true, createdAt: true },
      }),
    ]);

    if (!submission) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }

    return {
      id: submission.id,
      venueId: submission.venueId,
      title: submission.title,
      abstract: submission.abstract,
      keywords: submission.keywords,
      status: submission.status,
      submittedAt: submission.submittedAt,
      createdAt: submission.createdAt,
      updatedAt: submission.updatedAt,
      venue: submission.venue,
      authors: submission.authors,
      subjects: submission.subjects,
      versions: submission.versions,
      timeline: logs.map((l) => {
        const raw =
          l.details && typeof l.details === 'object' && !Array.isArray(l.details)
            ? (l.details as Record<string, unknown>)
            : {};
        return {
          id: l.id,
          action: l.action,
          details: {
            from: typeof raw['from'] === 'string' ? raw['from'] : null,
            to: typeof raw['to'] === 'string' ? raw['to'] : null,
            note: typeof raw['note'] === 'string' ? raw['note'] : null,
          },
          createdAt: l.createdAt,
        };
      }),
    };
  }

  private async assertOwner(submissionId: string, userId: string) {
    if (!UUID_REGEX.test(submissionId)) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: { id: true, submitterId: true, status: true },
    });
    if (!submission) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }
    if (submission.submitterId !== userId) {
      throw new ForbiddenException({
        code: 'SUBMISSION_FORBIDDEN',
        message: 'You do not have access to this submission',
        details: {},
      });
    }
    return submission;
  }

  async listMine(user: AuthUser) {
    const items = await this.prisma.submission.findMany({
      where: { submitterId: user.id },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        venueId: true,
        title: true,
        status: true,
        submittedAt: true,
        createdAt: true,
        updatedAt: true,
        venue: { select: { id: true, slug: true, name: true, type: true } },
        _count: { select: { versions: true, authors: true } },
      },
    });
    return { items, page: 1, pageSize: items.length || 20, total: items.length };
  }

  async create(user: AuthUser, dto: CreateSubmissionDto) {
    await this.verifyReferences(dto.venueId, dto.subjectIds);
    const authors = this.normalizeAuthors(dto.authors, user);
    const subjectConnect = Array.from(new Set(dto.subjectIds ?? [])).map((id) => ({ id }));
    const keywords = (dto.keywords ?? []).map((k) => k.trim()).filter((k) => k.length > 0);

    const created = await this.prisma.$transaction(async (tx) => {
      const submission = await tx.submission.create({
        data: {
          venueId: dto.venueId,
          submitterId: user.id,
          title: dto.title.trim(),
          abstract: dto.abstract?.trim() ?? '',
          keywords,
          status: SubmissionStatus.draft,
          authors: { create: authors },
          subjects: { connect: subjectConnect },
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          action: 'submission.create_draft',
          entity: 'Submission',
          entityId: submission.id,
          details: { from: null, to: SubmissionStatus.draft },
        },
      });

      return submission;
    });

    return this.loadAuthorSafeDetail(created.id);
  }

  async getByIdForAuthor(user: AuthUser, submissionId: string) {
    await this.assertOwner(submissionId, user.id);
    return this.loadAuthorSafeDetail(submissionId);
  }

  async updateDraft(user: AuthUser, submissionId: string, dto: UpdateSubmissionDto) {
    const existing = await this.assertOwner(submissionId, user.id);
    if (
      existing.status !== SubmissionStatus.draft &&
      existing.status !== SubmissionStatus.revision_requested
    ) {
      throw new ConflictException({
        code: 'SUBMISSION_NOT_EDITABLE',
        message: 'Submissions can only be edited in draft or revision_requested status',
        details: { status: existing.status },
      });
    }

    await this.verifyReferences(dto.venueId, dto.subjectIds);

    await this.prisma.$transaction(async (tx) => {
      if (dto.authors !== undefined) {
        await tx.authorship.deleteMany({ where: { submissionId } });
        if (dto.authors.length > 0) {
          await tx.authorship.createMany({
            data: dto.authors.map((a, idx) => ({
              submissionId,
              name: a.name.trim(),
              affiliation: a.affiliation?.trim() || null,
              userId: a.userId ?? null,
              position: idx + 1,
            })),
          });
        }
      }

      const subjectSet =
        dto.subjectIds !== undefined
          ? Array.from(new Set(dto.subjectIds)).map((id) => ({ id }))
          : undefined;

      await tx.submission.update({
        where: { id: submissionId },
        data: {
          ...(dto.venueId !== undefined ? { venueId: dto.venueId } : {}),
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.abstract !== undefined ? { abstract: dto.abstract.trim() } : {}),
          ...(dto.keywords !== undefined
            ? { keywords: dto.keywords.map((k) => k.trim()).filter((k) => k.length > 0) }
            : {}),
          ...(subjectSet !== undefined ? { subjects: { set: subjectSet } } : {}),
        },
      });
    });

    return this.loadAuthorSafeDetail(submissionId);
  }

  async uploadFile(
    user: AuthUser,
    submissionId: string,
    file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined,
    responseNote?: string,
  ) {
    const existing = await this.assertOwner(submissionId, user.id);
    if (
      existing.status !== SubmissionStatus.draft &&
      existing.status !== SubmissionStatus.revision_requested
    ) {
      throw new ConflictException({
        code: 'SUBMISSION_NOT_EDITABLE',
        message: 'PDFs can only be uploaded in draft or revision_requested status',
        details: { status: existing.status },
      });
    }

    const stored = await this.filesService.saveValidatedPdf(user.id, file);

    await this.prisma.$transaction(async (tx) => {
      const latest = await tx.submissionVersion.findFirst({
        where: { submissionId },
        orderBy: { number: 'desc' },
      });

      if (latest && latest.submittedAt === null) {
        await tx.submissionVersion.update({
          where: { id: latest.id },
          data: {
            fileId: stored.id,
            responseNote: responseNote?.trim() || latest.responseNote,
          },
        });
      } else {
        await tx.submissionVersion.create({
          data: {
            submissionId,
            number: (latest?.number ?? 0) + 1,
            fileId: stored.id,
            responseNote: responseNote?.trim() || null,
          },
        });
      }
    });

    return this.loadAuthorSafeDetail(submissionId);
  }

  async submit(user: AuthUser, submissionId: string, note?: string) {
    await this.assertOwner(submissionId, user.id);
    await this.workflow.transition({ submissionId, actorId: user.id, action: 'submit', note });
    return this.loadAuthorSafeDetail(submissionId);
  }

  async resubmit(user: AuthUser, submissionId: string, note?: string) {
    await this.assertOwner(submissionId, user.id);
    await this.workflow.transition({ submissionId, actorId: user.id, action: 'resubmit', note });
    return this.loadAuthorSafeDetail(submissionId);
  }

  async withdraw(user: AuthUser, submissionId: string, note?: string) {
    await this.assertOwner(submissionId, user.id);
    await this.workflow.transition({ submissionId, actorId: user.id, action: 'withdraw', note });
    return this.loadAuthorSafeDetail(submissionId);
  }

  async getVersionPdfUrl(
    user: AuthUser,
    submissionId: string,
    versionNumber: number,
  ) {
    if (!UUID_REGEX.test(submissionId)) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }

    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        authors: { select: { userId: true } },
        versions: {
          where: { number: versionNumber },
          include: {
            reviews: {
              select: { reviewerId: true, inviteStatus: true },
            },
          },
        },
      },
    });

    if (!submission || submission.versions.length === 0) {
      throw new NotFoundException({
        code: 'SUBMISSION_VERSION_NOT_FOUND',
        message: 'Submission version not found',
        details: { submissionId, versionNumber },
      });
    }

    const version = submission.versions[0]!;
    const isAuthor =
      submission.submitterId === user.id ||
      submission.authors.some((a) => a.userId !== null && a.userId === user.id);
    const isAdmin = user.roles.some((r) => r.role === Role.ADMIN);
    const isVenueEditor = user.roles.some(
      (r) => r.role === Role.EDITOR && r.venueId === submission.venueId,
    );
    const isAcceptedReviewer = version.reviews.some(
      (r) =>
        r.reviewerId === user.id &&
        (r.inviteStatus === InviteStatus.accepted || r.inviteStatus === InviteStatus.completed),
    );

    if (!isAuthor && !isAdmin && !isVenueEditor && !isAcceptedReviewer) {
      throw new ForbiddenException({
        code: 'SUBMISSION_PDF_FORBIDDEN',
        message: 'You do not have permission to open this manuscript version',
        details: {},
      });
    }

    return this.filesService.issueStoredFileUrl(version.fileId, 'inline');
  }
}
