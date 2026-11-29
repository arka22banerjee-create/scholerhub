import type { AuthUser } from '../types/auth-user.js';
import { Role } from '../../generated/prisma/enums.js';

export interface ArticleAccessSubject {
  openAccess: boolean;
  issue: {
    venueId: string;
  };
  authors: Array<{
    userId: string | null;
  }>;
}

export function canAccessArticlePdf(
  article: ArticleAccessSubject,
  user?: AuthUser | null,
): boolean {
  if (article.openAccess) {
    return true;
  }
  if (!user) {
    return false;
  }
  if (user.hasSubscription) {
    return true;
  }
  if (article.authors.some((author) => author.userId !== null && author.userId === user.id)) {
    return true;
  }
  return user.roles.some(
    (claim) =>
      claim.role === Role.ADMIN ||
      (claim.role === Role.EDITOR && claim.venueId === article.issue.venueId),
  );
}
