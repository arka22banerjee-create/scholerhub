import type {
  InviteStatus,
  Recommendation,
  SubmissionStatus,
  VenueType,
} from '../../../generated/prisma/enums.js';

export interface ReviewerAssignmentDto {
  id: string;
  versionId: string;
  inviteStatus: InviteStatus;
  dueAt: Date;
  score: number | null;
  comments: string | null;
  privateNote: string | null;
  recommendation: Recommendation | null;
  completedAt: Date | null;
  canOpenPdf: boolean;
  manuscript: {
    submissionId: string;
    versionNumber: number;
    title: string;
    abstract: string;
    keywords: string[];
    status: SubmissionStatus;
    venue: {
      id: string;
      slug: string;
      name: string;
      type: VenueType;
    };
    authors: Array<{
      name: string;
      affiliation: string | null;
      position: number;
    }>;
  };
}

export interface EditorReviewDto {
  id: string;
  inviteStatus: InviteStatus;
  dueAt: Date;
  score: number | null;
  comments: string | null;
  privateNote: string | null;
  recommendation: Recommendation | null;
  completedAt: Date | null;
  reviewer: {
    id: string;
    name: string;
    email: string;
    affiliation: string | null;
  };
}

export interface EditorSubmissionDto {
  id: string;
  venueId: string;
  title: string;
  abstract: string;
  keywords: string[];
  status: SubmissionStatus;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  submitter: {
    id: string;
    name: string;
    email: string;
  };
  venue: {
    id: string;
    slug: string;
    name: string;
    type: VenueType;
  };
  authors: Array<{
    id: string;
    userId: string | null;
    name: string;
    affiliation: string | null;
    position: number;
  }>;
  subjects: Array<{
    id: string;
    name: string;
  }>;
  versions: Array<{
    id: string;
    number: number;
    responseNote: string | null;
    submittedAt: Date | null;
    createdAt: Date;
    file: {
      id: string;
      originalName: string;
      size: number;
    };
    reviews: EditorReviewDto[];
  }>;
  article: { id: string; doiSample: string } | null;
}

export function toReviewerAssignmentDto(row: {
  id: string;
  versionId: string;
  inviteStatus: InviteStatus;
  dueAt: Date;
  score: number | null;
  comments: string | null;
  privateNote: string | null;
  recommendation: Recommendation | null;
  completedAt: Date | null;
  version: {
    number: number;
    submission: {
      id: string;
      title: string;
      abstract: string;
      keywords: string[];
      status: SubmissionStatus;
      venue: { id: string; slug: string; name: string; type: VenueType };
      authors: Array<{ name: string; affiliation: string | null; position: number }>;
    };
  };
}): ReviewerAssignmentDto {
  return {
    id: row.id,
    versionId: row.versionId,
    inviteStatus: row.inviteStatus,
    dueAt: row.dueAt,
    score: row.score,
    comments: row.comments,
    privateNote: row.privateNote,
    recommendation: row.recommendation,
    completedAt: row.completedAt,
    canOpenPdf:
      row.inviteStatus === 'accepted' || row.inviteStatus === 'completed',
    manuscript: {
      submissionId: row.version.submission.id,
      versionNumber: row.version.number,
      title: row.version.submission.title,
      abstract: row.version.submission.abstract,
      keywords: row.version.submission.keywords,
      status: row.version.submission.status,
      venue: row.version.submission.venue,
      authors: row.version.submission.authors,
    },
  };
}
