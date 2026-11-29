import { Injectable } from '@nestjs/common';
import { Prisma, type VenueType } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ARTICLE_SUMMARY_INCLUDE } from '../catalogue/catalogue.service.js';
import type { AdvancedSearchDto, AdvancedSearchRowDto } from './dto/advanced-search.dto.js';
import type { SearchQueryDto, SearchSort } from './dto/search-query.dto.js';

const PAGE_SIZE = 20;

type FacetOmitKey = 'year' | 'type' | 'venue' | 'subject' | 'openAccess';

@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  private async resolveSubjectIds(subjectParam?: string): Promise<string[] | undefined> {
    const trimmed = subjectParam?.trim();
    if (!trimmed) return undefined;

    const matched = await this.prisma.subject.findFirst({
      where: {
        OR: [
          { id: trimmed },
          { name: { equals: trimmed, mode: 'insensitive' } },
        ],
      },
      include: {
        children: { select: { id: true } },
      },
    });

    if (!matched) {
      return [];
    }
    return [matched.id, ...matched.children.map((c) => c.id)];
  }

  private buildWhereSql(
    q: string,
    dto: SearchQueryDto,
    subjectIds: string[] | undefined,
    omit: FacetOmitKey[] = [],
  ): Prisma.Sql {
    const omitSet = new Set<FacetOmitKey>(omit);
    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];

    if (q.length > 0) {
      conditions.push(Prisma.sql`a."searchVector" @@ websearch_to_tsquery('english', ${q})`);
    }
    if (!omitSet.has('year') && dto.yearFrom !== undefined) {
      conditions.push(Prisma.sql`i.year >= ${dto.yearFrom}`);
    }
    if (!omitSet.has('year') && dto.yearTo !== undefined) {
      conditions.push(Prisma.sql`i.year <= ${dto.yearTo}`);
    }
    if (!omitSet.has('type') && dto.type !== undefined) {
      conditions.push(Prisma.sql`v.type = ${dto.type}::"VenueType"`);
    }
    if (!omitSet.has('venue') && dto.venue?.trim()) {
      const venueTerm = dto.venue.trim();
      conditions.push(Prisma.sql`(v.slug = ${venueTerm} OR v.id = ${venueTerm})`);
    }
    if (!omitSet.has('subject') && subjectIds !== undefined) {
      if (subjectIds.length === 0) {
        conditions.push(Prisma.sql`FALSE`);
      } else {
        conditions.push(
          Prisma.sql`EXISTS (
            SELECT 1 FROM "_ArticleToSubject" ats
            WHERE ats."A" = a.id AND ats."B" IN (${Prisma.join(subjectIds)})
          )`,
        );
      }
    }
    if (!omitSet.has('openAccess') && dto.openAccess !== undefined) {
      conditions.push(Prisma.sql`a."openAccess" = ${dto.openAccess}`);
    }

    return Prisma.join(conditions, ' AND ');
  }

  private buildOrderSql(q: string, sort: SearchSort): Prisma.Sql {
    if (sort === 'oldest') {
      return Prisma.sql`a."publishedAt" ASC, a.id ASC`;
    }
    if (sort === 'cited') {
      return Prisma.sql`a."citationCount" DESC, a."publishedAt" DESC, a.id ASC`;
    }
    if (sort === 'relevance' && q.length > 0) {
      return Prisma.sql`ts_rank(a."searchVector", websearch_to_tsquery('english', ${q})) DESC, a."publishedAt" DESC, a.id ASC`;
    }
    return Prisma.sql`a."publishedAt" DESC, a.id ASC`;
  }

  async search(dto: SearchQueryDto) {
    const q = dto.q?.trim() ?? '';
    const page = dto.page ?? 1;
    const sort: SearchSort = dto.sort ?? 'relevance';
    const offset = (page - 1) * PAGE_SIZE;

    const subjectIds = await this.resolveSubjectIds(dto.subject);
    const mainWhere = this.buildWhereSql(q, dto, subjectIds);
    const orderSql = this.buildOrderSql(q, sort);

    const [
      countRows,
      idRows,
      typeFacets,
      venueFacets,
      subjectFacets,
      yearFacets,
      accessFacets,
    ] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(*)::int AS total
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        WHERE ${mainWhere}
      `,
      this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT a.id
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        WHERE ${mainWhere}
        ORDER BY ${orderSql}
        LIMIT ${PAGE_SIZE}
        OFFSET ${offset}
      `,
      this.prisma.$queryRaw<Array<{ type: VenueType; count: number }>>`
        SELECT v.type, COUNT(*)::int AS count
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        WHERE ${this.buildWhereSql(q, dto, subjectIds, ['type'])}
        GROUP BY v.type
        ORDER BY v.type ASC
      `,
      this.prisma.$queryRaw<Array<{ id: string; slug: string; name: string; count: number }>>`
        SELECT v.id, v.slug, v.name, COUNT(*)::int AS count
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        WHERE ${this.buildWhereSql(q, dto, subjectIds, ['venue'])}
        GROUP BY v.id, v.slug, v.name
        ORDER BY count DESC, v.name ASC
      `,
      this.prisma.$queryRaw<
        Array<{ id: string; name: string; parentId: string | null; count: number }>
      >`
        SELECT s.id, s.name, s."parentId", COUNT(DISTINCT a.id)::int AS count
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        JOIN "_ArticleToSubject" ats ON ats."A" = a.id
        JOIN "Subject" s ON s.id = ats."B"
        WHERE ${this.buildWhereSql(q, dto, subjectIds, ['subject'])}
        GROUP BY s.id, s.name, s."parentId"
        ORDER BY count DESC, s.name ASC
      `,
      this.prisma.$queryRaw<Array<{ year: number; count: number }>>`
        SELECT i.year, COUNT(*)::int AS count
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        WHERE ${this.buildWhereSql(q, dto, subjectIds, ['year'])}
        GROUP BY i.year
        ORDER BY i.year DESC
      `,
      this.prisma.$queryRaw<Array<{ openAccess: boolean; count: number }>>`
        SELECT a."openAccess", COUNT(*)::int AS count
        FROM "Article" a
        JOIN "Issue" i ON i.id = a."issueId"
        JOIN "Venue" v ON v.id = i."venueId"
        WHERE ${this.buildWhereSql(q, dto, subjectIds, ['openAccess'])}
        GROUP BY a."openAccess"
      `,
    ]);

    const total = countRows[0]?.total ?? 0;
    const orderedIds = idRows.map((r) => r.id);

    let items: Array<Record<string, unknown>> = [];
    if (orderedIds.length > 0) {
      const hydrated = await this.prisma.article.findMany({
        where: { id: { in: orderedIds } },
        include: ARTICLE_SUMMARY_INCLUDE,
      });
      const byId = new Map(hydrated.map((article) => [article.id, article]));
      items = orderedIds
        .map((id) => byId.get(id))
        .filter((item): item is NonNullable<typeof item> => item !== undefined);
    }

    const openCount = accessFacets.find((f) => f.openAccess === true)?.count ?? 0;
    const restrictedCount = accessFacets.find((f) => f.openAccess === false)?.count ?? 0;

    return {
      items,
      page,
      pageSize: PAGE_SIZE,
      total,
      facets: {
        types: typeFacets,
        venues: venueFacets,
        subjects: subjectFacets,
        years: yearFacets,
        openAccess: {
          open: openCount,
          restricted: restrictedCount,
        },
      },
    };
  }

  private buildFieldPredicate(row: AdvancedSearchRowDto): Prisma.Sql {
    const term = row.term.trim();
    switch (row.field) {
      case 'title':
        return Prisma.sql`to_tsvector('english', COALESCE(a.title, '')) @@ websearch_to_tsquery('english', ${term})`;
      case 'abstract':
        return Prisma.sql`to_tsvector('english', COALESCE(a.abstract, '')) @@ websearch_to_tsquery('english', ${term})`;
      case 'fullText':
        return Prisma.sql`to_tsvector('english', COALESCE(a."fullText", '')) @@ websearch_to_tsquery('english', ${term})`;
      case 'keywords':
        return Prisma.sql`to_tsvector('english', COALESCE(array_to_string(a.keywords, ' '), '')) @@ websearch_to_tsquery('english', ${term})`;
      case 'author':
        return Prisma.sql`EXISTS (
          SELECT 1 FROM "Authorship" au
          WHERE au."articleId" = a.id
          AND to_tsvector('english', COALESCE(au.name, '')) @@ websearch_to_tsquery('english', ${term})
        )`;
    }
  }

  buildAdvancedWhereSql(rows: AdvancedSearchRowDto[]): Prisma.Sql {
    let expr = this.buildFieldPredicate(rows[0]!);
    if (rows[0]!.operator === 'NOT') {
      expr = Prisma.sql`NOT (${expr})`;
    }

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]!;
      const pred = this.buildFieldPredicate(row);
      if (row.operator === 'OR') {
        expr = Prisma.sql`(${expr}) OR (${pred})`;
      } else if (row.operator === 'NOT') {
        expr = Prisma.sql`(${expr}) AND NOT (${pred})`;
      } else {
        expr = Prisma.sql`(${expr}) AND (${pred})`;
      }
    }

    return expr;
  }

  async advancedSearch(dto: AdvancedSearchDto) {
    const page = dto.page ?? 1;
    const offset = (page - 1) * PAGE_SIZE;
    const whereSql = this.buildAdvancedWhereSql(dto.rows);

    const [countRows, idRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(*)::int AS total
        FROM "Article" a
        WHERE ${whereSql}
      `,
      this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT a.id
        FROM "Article" a
        WHERE ${whereSql}
        ORDER BY a."publishedAt" DESC, a.id ASC
        LIMIT ${PAGE_SIZE}
        OFFSET ${offset}
      `,
    ]);

    const total = countRows[0]?.total ?? 0;
    const orderedIds = idRows.map((r) => r.id);

    let items: Array<Record<string, unknown>> = [];
    if (orderedIds.length > 0) {
      const hydrated = await this.prisma.article.findMany({
        where: { id: { in: orderedIds } },
        include: ARTICLE_SUMMARY_INCLUDE,
      });
      const byId = new Map(hydrated.map((article) => [article.id, article]));
      items = orderedIds
        .map((id) => byId.get(id))
        .filter((item): item is NonNullable<typeof item> => item !== undefined);
    }

    return {
      items,
      page,
      pageSize: PAGE_SIZE,
      total,
    };
  }
}
