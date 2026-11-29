import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../common/types/auth-user.js';
import { InviteStatus, Role, SubmissionStatus, UserStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import type { CreateInvitationDto, UpdateReviewDto } from './dto/review.dto.js';
import {
  type EditorSubmissionDto,
  type ReviewerAssignmentDto,
  toReviewerAssignmentDto,
} from './dto/review-responses.dto.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REVIEWER_QUERY_INCLUDE = {
  version: {
    select: {
      number: true,
      submission: {
        select: {
          id: true,
          title: true,
          abstract: true,
          keywords: true,
          status: true,
          venue: { select: { id: true, slug: true, name: true, type: true } },
          authors: {
            orderBy: { position: 'asc' as const },
            select: { name: true, affiliation: true, position: true },
          },
        },
      },
    },
  },
} as const;

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobsService: JobsService,
  ) {}

  private editorVenueIds(user: AuthUser): string[] {
    return user.roles
      .filter((r) => r.role === Role.EDITOR && r.venueId !== null)
      .map((r) => r.venueId!);
  }

  async listEditorSubmissions(user: AuthUser): Promise<{
    items: EditorSubmissionDto[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    const venueIds = this.editorVenueIds(user);
    if (venueIds.length === 0) {
      return { items: [], page: 1, pageSize: 20, total: 0 };
    }

    const items = await this.prisma.submission.findMany({
      where: {
        venueId: { in: venueIds },
        status: { not: SubmissionStatus.draft },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        venueId: true,
        title: true,
        abstract: true,
        keywords: true,
        status: true,
        submittedAt: true,
        createdAt: true,
        updatedAt: true,
        submitter: { select: { id: true, name: true, email: true } },
        venue: { select: { id: true, slug: true, name: true, type: true } },
        authors: {
          orderBy: { position: 'asc' },
          select: { id: true, userId: true, name: true, affiliation: true, position: true },
        },
        subjects: {
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        },
        versions: {
          orderBy: { number: 'asc' },
          select: {
            id: true,
            number: true,
            responseNote: true,
            submittedAt: true,
            createdAt: true,
            file: { select: { id: true, originalName: true, size: true } },
            reviews: {
              orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                inviteStatus: true,
                dueAt: true,
                score: true,
                comments: true,
                privateNote: true,
                recommendation: true,
                completedAt: true,
                reviewer: {
                  select: { id: true, name: true, email: true, affiliation: true },
                },
              },
            },
          },
        },
        article: { select: { id: true, doiSample: true } },
      },
    });

    return {
      items,
      page: 1,
      pageSize: items.length || 20,
      total: items.length,
    };
  }

  async inviteReviewer(
    editor: AuthUser,
    submissionId: string,
    dto: CreateInvitationDto,
  ) {
    if (!UUID_REGEX.test(submissionId)) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }

    const dueAt = new Date(dto.dueAt);
    if (Number.isNaN(dueAt.getTime()) || dueAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'INVALID_DUE_DATE',
        message: 'dueAt must be a valid future date',
        details: {},
      });
    }

    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        authors: { select: { userId: true } },
        versions: { orderBy: { number: 'desc' }, take: 1 },
      },
    });
    if (!submission) {
      throw new NotFoundException({
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Submission not found',
        details: { submissionId },
      });
    }

    const isVenueEditor = this.editorVenueIds(editor).includes(submission.venueId);
    if (!isVenueEditor) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_VENUE',
        message: 'You are not an editor for this submission venue',
        details: {},
      });
    }

    if (submission.status !== SubmissionStatus.under_review) {
      throw new ConflictException({
        code: 'INVALID_STATUS_FOR_INVITE',
        message: 'Reviewers can only be invited when submission is under_review',
        details: { status: submission.status },
      });
    }

    const latestVersion = submission.versions[0];
    if (!latestVersion) {
      throw new ConflictException({
        code: 'MISSING_SUBMISSION_VERSION',
        message: 'Submission has no uploaded manuscript version',
        details: {},
      });
    }

    const email = dto.reviewerEmail.trim().toLowerCase();
    const reviewer = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, status: true },
    });
    if (!reviewer || reviewer.status !== UserStatus.active) {
      throw new NotFoundException({
        code: 'REVIEWER_NOT_FOUND',
        message: 'Invited reviewer account not found or inactive',
        details: { reviewerEmail: email },
      });
    }

    const isSelfAuthor =
      submission.submitterId === reviewer.id ||
      submission.authors.some((a) => a.userId !== null && a.userId === reviewer.id);
    if (isSelfAuthor || reviewer.id === editor.id) {
      throw new ForbiddenException({
        code: 'CONFLICT_OF_INTEREST',
        message: 'Authors and the handling editor cannot be assigned to review this submission',
        details: {},
      });
    }

    const existingInvite = await this.prisma.review.findUnique({
      where: { versionId_reviewerId: { versionId: latestVersion.id, reviewerId: reviewer.id } },
    });
    if (existingInvite) {
      throw new ConflictException({
        code: 'REVIEWER_ALREADY_INVITED',
        message: 'This reviewer is already invited for the current version',
        details: {},
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const existingRole = await tx.userRole.findFirst({
        where: { userId: reviewer.id, role: Role.REVIEWER, venueId: null },
      });
      if (!existingRole) {
        await tx.userRole.create({
          data: { userId: reviewer.id, role: Role.REVIEWER, venueId: null },
        });
      }

      const review = await tx.review.create({
        data: {
          versionId: latestVersion.id,
          reviewerId: reviewer.id,
          inviteStatus: InviteStatus.invited,
          dueAt,
        },
        select: {
          id: true,
          inviteStatus: true,
          dueAt: true,
          reviewer: { select: { id: true, name: true, email: true, affiliation: true } },
        },
      });

      await tx.notification.create({
        data: {
          userId: reviewer.id,
          type: 'review_invitation',
          message: `You have been invited to review "${submission.title}" (due ${dueAt.toISOString().slice(0, 10)}).`,
          link: '/dashboard/reviews',
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: editor.id,
          action: 'review.invite',
          entity: 'Submission',
          entityId: submissionId,
          details: { versionId: latestVersion.id, reviewerId: reviewer.id, dueAt },
        },
      });

      return review;
    });

    // Enqueue email only after the transaction has committed.
    await this.jobsService.enqueueEmail(
      {
        to: reviewer.email,
        subject: `Peer review invitation: ${submission.title}`,
        text: `Hello ${reviewer.name},\n\nYou have been invited to review "${submission.title}". Due date: ${dueAt.toISOString().slice(0, 10)}.\n\nRespond on ScholarHub under Peer Reviews.`,
      },
      `email-invite-${created.id}`,
    );

    return created;
  }

  async listMyReviews(user: AuthUser): Promise<{
    items: ReviewerAssignmentDto[];
    page: number;
    pageSize: number;
    total: number;
  }> {
    const rows = await this.prisma.review.findMany({
      where: { reviewerId: user.id },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      include: REVIEWER_QUERY_INCLUDE,
    });
    const items = rows.map(toReviewerAssignmentDto);
    return { items, page: 1, pageSize: items.length || 20, total: items.length };
  }

  async getMyReviewById(user: AuthUser, reviewId: string): Promise<ReviewerAssignmentDto> {
    if (!UUID_REGEX.test(reviewId)) {
      throw new NotFoundException({
        code: 'REVIEW_NOT_FOUND',
        message: 'Review not found',
        details: { reviewId },
      });
    }
    const row = await this.prisma.review.findUnique({
      where: { id: reviewId },
      include: REVIEWER_QUERY_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException({
        code: 'REVIEW_NOT_FOUND',
        message: 'Review not found',
        details: { reviewId },
      });
    }
    if (row.reviewerId !== user.id) {
      throw new ForbiddenException({
        code: 'REVIEW_FORBIDDEN',
        message: 'You are not assigned to this review',
        details: {},
      });
    }
    return toReviewerAssignmentDto(row);
  }

  async updateMyReview(
    user: AuthUser,
    reviewId: string,
    dto: UpdateReviewDto,
  ): Promise<ReviewerAssignmentDto> {
    if (!UUID_REGEX.test(reviewId)) {
      throw new NotFoundException({
        code: 'REVIEW_NOT_FOUND',
        message: 'Review not found',
        details: { reviewId },
      });
    }

    const row = await this.prisma.review.findUnique({
      where: { id: reviewId },
      include: {
        version: { select: { submissionId: true } },
      },
    });
    if (!row) {
      throw new NotFoundException({
        code: 'REVIEW_NOT_FOUND',
        message: 'Review not found',
        details: { reviewId },
      });
    }
    if (row.reviewerId !== user.id) {
      throw new ForbiddenException({
        code: 'REVIEW_FORBIDDEN',
        message: 'You are not assigned to this review',
        details: {},
      });
    }

    // Invitation response flow
    if (dto.inviteStatus) {
      if (row.inviteStatus !== InviteStatus.invited) {
        throw new ConflictException({
          code: 'INVITATION_ALREADY_RESPONDED',
          message: 'Invitation has already been responded to',
          details: { inviteStatus: row.inviteStatus },
        });
      }
      const updated = await this.prisma.$transaction(async (tx) => {
        const res = await tx.review.update({
          where: { id: reviewId },
          data: { inviteStatus: dto.inviteStatus },
          include: REVIEWER_QUERY_INCLUDE,
        });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: `review.${dto.inviteStatus}`,
            entity: 'Submission',
            entityId: row.version.submissionId,
            details: { reviewId },
          },
        });
        return res;
      });
      return toReviewerAssignmentDto(updated);
    }

    if (row.inviteStatus !== InviteStatus.accepted) {
      throw new ConflictException({
        code: 'REVIEW_NOT_EDITABLE',
        message: 'Review can only be submitted after accepting the invitation and before completion',
        details: { inviteStatus: row.inviteStatus },
      });
    }

    const nextScore = dto.score ?? row.score;
    const nextComments = dto.comments !== undefined ? dto.comments.trim() : row.comments;
    const nextPrivateNote =
      dto.privateNote !== undefined ? dto.privateNote.trim() || null : row.privateNote;
    const nextRecommendation = dto.recommendation ?? row.recommendation;

    if (dto.submit) {
      if (!nextScore || !nextComments || !nextRecommendation) {
        throw new BadRequestException({
          code: 'REVIEW_INCOMPLETE',
          message: 'Score (1-5), comments, and recommendation are required to submit a review',
          details: {},
        });
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.review.update({
        where: { id: reviewId },
        data: {
          score: nextScore,
          comments: nextComments,
          privateNote: nextPrivateNote,
          recommendation: nextRecommendation,
          ...(dto.submit
            ? { inviteStatus: InviteStatus.completed, completedAt: new Date() }
            : {}),
        },
        include: REVIEWER_QUERY_INCLUDE,
      });

      if (dto.submit) {
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: 'review.complete',
            entity: 'Submission',
            entityId: row.version.submissionId,
            details: { reviewId, recommendation: nextRecommendation },
          },
        });
      }

      return res;
    });

    return toReviewerAssignmentDto(updated);
  }
}
