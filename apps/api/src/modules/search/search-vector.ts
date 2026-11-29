import type { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Recomputes the weighted PostgreSQL tsvector column for an article using parameterised SQL.
 * Weights: title (A), keywords & author names (B), abstract (C), fullText (D).
 */
export async function refreshSearchVector(prisma: PrismaClient, articleId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Article" AS a
    SET "searchVector" =
      setweight(to_tsvector('english', COALESCE(a.title, '')), 'A') ||
      setweight(to_tsvector('english', COALESCE(array_to_string(a.keywords, ' '), '')), 'B') ||
      setweight(
        to_tsvector(
          'english',
          COALESCE(
            (
              SELECT string_agg(au.name, ' ')
              FROM "Authorship" au
              WHERE au."articleId" = a.id
            ),
            ''
          )
        ),
        'B'
      ) ||
      setweight(to_tsvector('english', COALESCE(a.abstract, '')), 'C') ||
      setweight(to_tsvector('english', COALESCE(a."fullText", '')), 'D')
    WHERE a.id = ${articleId}
  `;
}
