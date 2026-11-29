import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  InviteStatus,
  type Prisma,
  SubmissionStatus,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { JobsService } from '../jobs/jobs.service.js';

export type SubmissionAction =
  | 'submit'
  | 'start_review'
  | 'revise'
  | 'accept'
  | 'reject'
  | 'resubmit'
  | 'resume'
  | 'publish'
  | 'withdraw';

export const SUBMISSION_TRANSITIONS: Record<
  SubmissionStatus,
  Partial<Record<SubmissionAction, SubmissionStatus>>
> = {
  [SubmissionStatus.draft]: {
    submit: SubmissionStatus.submitted,
    withdraw: SubmissionStatus.withdrawn,
  },
  [SubmissionStatus.submitted]: {
    start_review: SubmissionStatus.under_review,
    reject: SubmissionStatus.rejected,
    withdraw: SubmissionStatus.withdrawn,
  },
  [SubmissionStatus.under_review]: {
    revise: SubmissionStatus.revision_requested,
    accept: SubmissionStatus.accepted,
    reject: SubmissionStatus.rejected,
    withdraw: SubmissionStatus.withdrawn,
  },
  [SubmissionStatus.revision_requested]: {
    resubmit: SubmissionStatus.revision_requested,
    resume: SubmissionStatus.under_review,
    withdraw: SubmissionStatus.withdrawn,
  },
  [SubmissionStatus.accepted]: {
    publish: SubmissionStatus.published,
    withdraw: SubmissionStatus.withdrawn,
  },
  [SubmissionStatus.published]: {},
  [SubmissionStatus.rejected]: {},
  [SubmissionStatus.withdrawn]: {},
};

const EDITOR_ACTIONS = new Set<SubmissionAction>([
  'start_review',
  'revise',
  'accept',
  'reject',
  'resume',
  'publish',
]);

export interface TransitionParams {
  submissionId: string;
  actorId: string;
  action: SubmissionAction;
  note?: string;
  afterTransition?: (tx: Prisma.TransactionClient) => Promise<void>;
}

@Injectable()
export class SubmissionWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly jobsService?: JobsService,
  ) {}

  async transition(params: TransitionParams) {
    const { submissionId, actorId, action, note, afterTransition } = params;

    let emailContext: {
      to: string;
      name: string;
      title: string;
      nextStatus: SubmissionStatus;
      auditId: string;
    } | null = null;

    const result = await this.prisma.$transaction(async (tx) => {
      const submission = await tx.submission.findUnique({
        where: { id: submissionId },
        include: {
          submitter: { select: { id: true, email: true, name: true } },
          authors: { select: { userId: true } },
          subjects: { select: { id: true } },
          versions: {
            orderBy: { number: 'desc' },
            include: {
              reviews: { select: { inviteStatus: true } },
            },
          },
        },
      });

      if (!submission) {
        throw new NotFoundException({
          code: 'SUBMISSION_NOT_FOUND',
          message: 'Submission not found',
          details: { submissionId },
        });
      }

      const nextStatus = SUBMISSION_TRANSITIONS[submission.status]?.[action];
      if (!nextStatus) {
        throw new ConflictException({
          code: 'INVALID_STATUS_TRANSITION',
          message: `Cannot ${action} a submission in ${submission.status} status`,
          details: { from: submission.status, action },
        });
      }

      if (EDITOR_ACTIONS.has(action)) {
        const isAuthorOrSubmitter =
          submission.submitterId === actorId ||
          submission.authors.some((a) => a.userId !== null && a.userId === actorId);
        if (isAuthorOrSubmitter) {
          throw new ForbiddenException({
            code: 'CONFLICT_OF_INTEREST',
            message: 'Authors and submitters cannot perform editorial actions on their own submission',
            details: {},
          });
        }
      }

      const now = new Date();
      const latestVersion = submission.versions[0];

      if (action === 'submit') {
        const missing: string[] = [];
        if (!submission.title.trim()) missing.push('title');
        if (!submission.abstract.trim()) missing.push('abstract');
        if (submission.authors.length === 0) missing.push('authors');
        if (submission.subjects.length === 0) missing.push('subjects');
        if (!latestVersion) missing.push('pdf');
        if (missing.length > 0) {
          throw new ConflictException({
            code: 'SUBMISSION_INCOMPLETE',
            message: `Submission is missing required fields: ${missing.join(', ')}`,
            details: { missing },
          });
        }
        await tx.submissionVersion.update({
          where: { id: latestVersion!.id },
          data: { submittedAt: now },
        });
      }

      if (action === 'resubmit') {
        if (!latestVersion || latestVersion.submittedAt !== null) {
          throw new ConflictException({
            code: 'REVISED_VERSION_REQUIRED',
            message: 'Upload a new revised PDF version before resubmitting',
            details: {},
          });
        }
        await tx.submissionVersion.update({
          where: { id: latestVersion.id },
          data: { submittedAt: now },
        });
      }

      if (action === 'resume') {
        const latestRevise = await tx.auditLog.findFirst({
          where: { entity: 'Submission', entityId: submissionId, action: 'submission.revise' },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
        const latestResubmit = await tx.auditLog.findFirst({
          where: { entity: 'Submission', entityId: submissionId, action: 'submission.resubmit' },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
        if (
          !latestVersion ||
          latestVersion.submittedAt === null ||
          !latestResubmit ||
          (latestRevise && latestResubmit.createdAt < latestRevise.createdAt)
        ) {
          throw new ConflictException({
            code: 'RESUBMIT_REQUIRED',
            message: 'Author must upload and resubmit a revised version before review can resume',
            details: {},
          });
        }
      }

      if (action === 'accept' || action === 'revise') {
        const hasCompletedReview =
          latestVersion?.reviews.some((r) => r.inviteStatus === InviteStatus.completed) ?? false;
        if (!hasCompletedReview) {
          throw new ConflictException({
            code: 'COMPLETED_REVIEW_REQUIRED',
            message: 'At least one completed review of the current version is required',
            details: {},
          });
        }
      }

      const updated = await tx.submission.update({
        where: { id: submissionId },
        data: {
          status: nextStatus,
          ...(action === 'submit' ? { submittedAt: now } : {}),
        },
      });

      if (afterTransition) {
        await afterTransition(tx);
      }

      const audit = await tx.auditLog.create({
        data: {
          actorId,
          action: `submission.${action}`,
          entity: 'Submission',
          entityId: submissionId,
          details: {
            from: submission.status,
            to: nextStatus,
            note: note?.trim() || null,
          },
        },
        select: { id: true },
      });

      if (submission.submitter?.id) {
        await tx.notification.create({
          data: {
            userId: submission.submitter.id,
            type: 'submission_status',
            message: `Submission "${submission.title}" status is now ${nextStatus}.`,
            link: '/dashboard/submissions',
          },
        });
        emailContext = {
          to: submission.submitter.email,
          name: submission.submitter.name,
          title: submission.title,
          nextStatus,
          auditId: audit.id,
        };
      }

      return updated;
    });

    if (emailContext && this.jobsService) {
      const ctx = emailContext as {
        to: string;
        name: string;
        title: string;
        nextStatus: SubmissionStatus;
        auditId: string;
      };
      await this.jobsService.enqueueEmail(
        {
          to: ctx.to,
          subject: `Submission status update: ${ctx.title}`,
          text: `Hello ${ctx.name},\n\nYour submission "${ctx.title}" moved to status: ${ctx.nextStatus}.`,
        },
        `email-status-${ctx.auditId}`,
      );
    }

    return result;
  }
}
