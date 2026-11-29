import { ConflictException, ForbiddenException } from '@nestjs/common';
import { InviteStatus, SubmissionStatus } from '../../generated/prisma/enums.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import {
  SUBMISSION_TRANSITIONS,
  type SubmissionAction,
  SubmissionWorkflowService,
} from './submission-workflow.service.js';

const ALL_STATUSES: SubmissionStatus[] = [
  SubmissionStatus.draft,
  SubmissionStatus.submitted,
  SubmissionStatus.under_review,
  SubmissionStatus.revision_requested,
  SubmissionStatus.accepted,
  SubmissionStatus.published,
  SubmissionStatus.rejected,
  SubmissionStatus.withdrawn,
];

const ALL_ACTIONS: SubmissionAction[] = [
  'submit',
  'start_review',
  'revise',
  'accept',
  'reject',
  'resubmit',
  'resume',
  'publish',
  'withdraw',
];

function makeMockPrisma(overrides: {
  status: SubmissionStatus;
  submitterId?: string;
  incomplete?: boolean;
  latestSubmittedAt?: Date | null;
  hasCompletedReview?: boolean;
  resubmittedAfterRevise?: boolean;
}) {
  const submitterId = overrides.submitterId ?? 'author-1';
  const versions =
    overrides.incomplete
      ? []
      : [
          {
            id: 'ver-1',
            number: 1,
            submittedAt: overrides.latestSubmittedAt === undefined ? new Date() : overrides.latestSubmittedAt,
            reviews: overrides.hasCompletedReview
              ? [{ inviteStatus: InviteStatus.completed }]
              : [],
          },
        ];

  const tx = {
    submission: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'sub-1',
        submitterId,
        submitter: { id: submitterId, email: 'author@scholarhub.test', name: 'Author' },
        status: overrides.status,
        title: overrides.incomplete ? '' : 'Valid Paper Title',
        abstract: overrides.incomplete ? '' : 'Valid abstract text',
        authors: overrides.incomplete ? [] : [{ userId: submitterId }],
        subjects: overrides.incomplete ? [] : [{ id: 'subj-1' }],
        versions,
      }),
      update: vi.fn().mockImplementation(({ data }: { data: { status: SubmissionStatus } }) =>
        Promise.resolve({ id: 'sub-1', status: data.status }),
      ),
    },
    submissionVersion: {
      update: vi.fn().mockResolvedValue({}),
    },
    notification: {
      create: vi.fn().mockResolvedValue({}),
    },
    auditLog: {
      findFirst: vi.fn().mockImplementation(({ where }: { where: { action: string } }) => {
        if (where.action === 'submission.revise') {
          return Promise.resolve({ createdAt: new Date('2026-01-01T00:00:00Z') });
        }
        if (where.action === 'submission.resubmit') {
          return Promise.resolve(
            overrides.resubmittedAfterRevise === false
              ? null
              : { createdAt: new Date('2026-01-02T00:00:00Z') },
          );
        }
        return Promise.resolve(null);
      }),
      create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    },
  };

  const prisma = {
    $transaction: vi.fn().mockImplementation((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaService;

  return { prisma, tx };
}

describe('SubmissionWorkflowService', () => {
  it('executes every allowed transition and writes AuditLog', async () => {
    for (const from of ALL_STATUSES) {
      const allowed = SUBMISSION_TRANSITIONS[from];
      for (const action of Object.keys(allowed) as SubmissionAction[]) {
        const expectedTo = allowed[action]!;
        const { prisma, tx } = makeMockPrisma({
          status: from,
          submitterId: 'author-1',
          latestSubmittedAt: action === 'resubmit' ? null : new Date(),
          hasCompletedReview: true,
          resubmittedAfterRevise: true,
        });
        const service = new SubmissionWorkflowService(prisma);
        const actorId = ['submit', 'resubmit', 'withdraw'].includes(action)
          ? 'author-1'
          : 'editor-1';

        const result = await service.transition({
          submissionId: 'sub-1',
          actorId,
          action,
          note: 'workflow note',
        });

        expect(result.status).toBe(expectedTo);
        expect(tx.auditLog.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              actorId,
              action: `submission.${action}`,
              entity: 'Submission',
              entityId: 'sub-1',
            }),
          }),
        );
      }
    }
  });

  it('rejects every forbidden status/action pair with 409 ConflictException', async () => {
    for (const from of ALL_STATUSES) {
      const allowed = SUBMISSION_TRANSITIONS[from];
      for (const action of ALL_ACTIONS) {
        if (allowed[action]) continue;
        const { prisma } = makeMockPrisma({ status: from });
        const service = new SubmissionWorkflowService(prisma);

        await expect(
          service.transition({
            submissionId: 'sub-1',
            actorId: 'editor-1',
            action,
          }),
        ).rejects.toThrow(ConflictException);
      }
    }
  });

  it('enforces preconditions for submit, resubmit, resume, accept/revise, and editor conflict', async () => {
    // Incomplete submit -> 409
    const incomplete = makeMockPrisma({ status: SubmissionStatus.draft, incomplete: true });
    await expect(
      new SubmissionWorkflowService(incomplete.prisma).transition({
        submissionId: 'sub-1',
        actorId: 'author-1',
        action: 'submit',
      }),
    ).rejects.toThrow(ConflictException);

    // Resubmit without new unsubmitted version -> 409
    const noNewVer = makeMockPrisma({
      status: SubmissionStatus.revision_requested,
      latestSubmittedAt: new Date(),
    });
    await expect(
      new SubmissionWorkflowService(noNewVer.prisma).transition({
        submissionId: 'sub-1',
        actorId: 'author-1',
        action: 'resubmit',
      }),
    ).rejects.toThrow(ConflictException);

    // Resume before author resubmitted -> 409
    const notResubmitted = makeMockPrisma({
      status: SubmissionStatus.revision_requested,
      latestSubmittedAt: null,
      resubmittedAfterRevise: false,
    });
    await expect(
      new SubmissionWorkflowService(notResubmitted.prisma).transition({
        submissionId: 'sub-1',
        actorId: 'editor-1',
        action: 'resume',
      }),
    ).rejects.toThrow(ConflictException);

    // Accept / revise without completed review -> 409
    const noReview = makeMockPrisma({
      status: SubmissionStatus.under_review,
      hasCompletedReview: false,
    });
    await expect(
      new SubmissionWorkflowService(noReview.prisma).transition({
        submissionId: 'sub-1',
        actorId: 'editor-1',
        action: 'accept',
      }),
    ).rejects.toThrow(ConflictException);
    await expect(
      new SubmissionWorkflowService(noReview.prisma).transition({
        submissionId: 'sub-1',
        actorId: 'editor-1',
        action: 'revise',
      }),
    ).rejects.toThrow(ConflictException);

    // Editor acting on own submission -> 403
    const selfEdit = makeMockPrisma({
      status: SubmissionStatus.submitted,
      submitterId: 'editor-1',
    });
    await expect(
      new SubmissionWorkflowService(selfEdit.prisma).transition({
        submissionId: 'sub-1',
        actorId: 'editor-1',
        action: 'start_review',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
