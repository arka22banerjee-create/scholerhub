export type RoleName = 'READER' | 'AUTHOR' | 'REVIEWER' | 'EDITOR' | 'ADMIN';

export interface UserRoleClaim {
  role: RoleName;
  venueId: string | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  affiliation: string | null;
  bio: string | null;
  hasSubscription: boolean;
  status: 'active' | 'disabled' | 'deleted';
  createdAt: string;
  roles: UserRoleClaim[];
}

export interface AuthSessionResponse {
  accessToken: string;
  user: UserProfile;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export type VenueType = 'journal' | 'conference';

export interface ArticleAuthor {
  id: string;
  userId: string | null;
  name: string;
  affiliation: string | null;
  position: number;
}

export interface SubjectSummary {
  id: string;
  name: string;
  parentId: string | null;
  articleCount?: number;
  children?: SubjectSummary[];
}

export interface ArticleIssueSummary {
  id: string;
  year: number;
  volume: number;
  number: number;
  publishedAt: string | null;
  venueId: string;
  venue: {
    id: string;
    slug: string;
    name: string;
    type: VenueType;
  };
}

export interface ArticleSummary {
  id: string;
  title: string;
  abstract: string;
  keywords: string[];
  doiSample: string;
  openAccess: boolean;
  publishedAt: string;
  citationCount: number;
  viewCount: number;
  downloadCount: number;
  authors: ArticleAuthor[];
  subjects: SubjectSummary[];
  issue: ArticleIssueSummary;
}

export interface ArticleReference {
  id: string;
  position: number;
  rawText: string;
  citedArticle: {
    id: string;
    title: string;
    doiSample: string;
  } | null;
}

export interface ArticleDetail extends ArticleSummary {
  hasAccess: boolean;
  file: {
    id: string;
    originalName: string;
    size: number;
    mimeType: string;
  };
  references: ArticleReference[];
}

export interface SearchFacets {
  types: Array<{ type: VenueType; count: number }>;
  venues: Array<{ id: string; slug: string; name: string; count: number }>;
  subjects: Array<{ id: string; name: string; parentId: string | null; count: number }>;
  years: Array<{ year: number; count: number }>;
  openAccess: { open: number; restricted: number };
}

export interface SearchResponse {
  items: ArticleSummary[];
  page: number;
  pageSize: number;
  total: number;
  facets: SearchFacets;
}

export interface VenueListItem {
  id: string;
  slug: string;
  name: string;
  type: VenueType;
  description: string;
  issueCount: number;
  articleCount: number;
}

export interface VenueDetail {
  id: string;
  slug: string;
  name: string;
  type: VenueType;
  description: string;
  issues: Array<{
    id: string;
    year: number;
    volume: number;
    number: number;
    publishedAt: string | null;
    articleCount: number;
  }>;
}

export interface IssueDetail {
  id: string;
  year: number;
  volume: number;
  number: number;
  publishedAt: string | null;
  venue: {
    id: string;
    slug: string;
    name: string;
    type: VenueType;
    description: string;
  };
  articles: ArticleSummary[];
}

export interface HomeResponse {
  recentArticles: ArticleSummary[];
  mostDownloadedArticles: ArticleSummary[];
  subjects: SubjectSummary[];
}
