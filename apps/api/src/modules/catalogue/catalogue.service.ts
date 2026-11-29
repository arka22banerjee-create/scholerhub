import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/types/auth-user.js';
import { canAccessArticlePdf } from '../../common/utils/article-access.js';
import { EventType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ARTICLE_SUMMARY_INCLUDE = {
  authors: {
    orderBy: { position: 'asc' as const },
    select: {
      id: true,
      userId: true,
      name: true,
      affiliation: true,
      position: true,
    },
  },
  subjects: {
    orderBy: { name: 'asc' as const },
    select: {
      id: true,
      name: true,
      parentId: true,
    },
  },
  issue: {
    select: {
      id: true,
      year: true,
      volume: true,
      number: true,
      publishedAt: true,
      venueId: true,
      venue: {
        select: {
          id: true,
          slug: true,
          name: true,
          type: true,
        },
      },
    },
  },
} as const;

@Injectable()
export class CatalogueService {
  constructor(private readonly prisma: PrismaService) {}

  async getHome() {
    const [recentArticles, mostDownloadedArticles, subjects] = await Promise.all([
      this.prisma.article.findMany({
        take: 6,
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        include: ARTICLE_SUMMARY_INCLUDE,
      }),
      this.prisma.article.findMany({
        take: 6,
        orderBy: [{ downloadCount: 'desc' }, { publishedAt: 'desc' }, { id: 'asc' }],
        include: ARTICLE_SUMMARY_INCLUDE,
      }),
      this.getSubjects(),
    ]);

    return {
      recentArticles,
      mostDownloadedArticles,
      subjects,
    };
  }

  async getVenues() {
    const venues = await this.prisma.venue.findMany({
      orderBy: { name: 'asc' },
      include: {
        issues: {
          select: {
            _count: { select: { articles: true } },
          },
        },
        _count: {
          select: { issues: true },
        },
      },
    });

    return venues.map((venue) => ({
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      type: venue.type,
      description: venue.description,
      issueCount: venue._count.issues,
      articleCount: venue.issues.reduce((sum, issue) => sum + issue._count.articles, 0),
    }));
  }

  async getVenueBySlug(slug: string) {
    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      include: {
        issues: {
          orderBy: [{ year: 'desc' }, { volume: 'desc' }, { number: 'desc' }],
          include: {
            _count: {
              select: { articles: true },
            },
          },
        },
      },
    });

    if (!venue) {
      throw new NotFoundException({
        code: 'VENUE_NOT_FOUND',
        message: 'Venue not found',
        details: { slug },
      });
    }

    return {
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      type: venue.type,
      description: venue.description,
      issues: venue.issues.map((issue) => ({
        id: issue.id,
        year: issue.year,
        volume: issue.volume,
        number: issue.number,
        publishedAt: issue.publishedAt,
        articleCount: issue._count.articles,
      })),
    };
  }

  async getIssueById(id: string) {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException({
        code: 'ISSUE_NOT_FOUND',
        message: 'Issue not found',
        details: { id },
      });
    }

    const issue = await this.prisma.issue.findUnique({
      where: { id },
      include: {
        venue: {
          select: {
            id: true,
            slug: true,
            name: true,
            type: true,
            description: true,
          },
        },
        articles: {
          orderBy: [{ publishedAt: 'desc' }, { title: 'asc' }],
          include: ARTICLE_SUMMARY_INCLUDE,
        },
      },
    });

    if (!issue) {
      throw new NotFoundException({
        code: 'ISSUE_NOT_FOUND',
        message: 'Issue not found',
        details: { id },
      });
    }

    return issue;
  }

  async getSubjects() {
    const roots = await this.prisma.subject.findMany({
      where: { parentId: null },
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { articles: true } },
        children: {
          orderBy: { name: 'asc' },
          include: {
            _count: { select: { articles: true } },
          },
        },
      },
    });

    return roots.map((root) => ({
      id: root.id,
      name: root.name,
      parentId: root.parentId,
      articleCount: root._count.articles,
      children: root.children.map((child) => ({
        id: child.id,
        name: child.name,
        parentId: child.parentId,
        articleCount: child._count.articles,
      })),
    }));
  }

  async getArticleById(id: string, user?: AuthUser | null, countView = true) {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { id },
      });
    }

    const article = await this.prisma.article.findUnique({
      where: { id },
      include: {
        ...ARTICLE_SUMMARY_INCLUDE,
        file: {
          select: {
            id: true,
            originalName: true,
            size: true,
            mimeType: true,
          },
        },
        references: {
          orderBy: { position: 'asc' },
          include: {
            citedArticle: {
              select: {
                id: true,
                title: true,
                doiSample: true,
              },
            },
          },
        },
      },
    });

    if (!article) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { id },
      });
    }

    let viewCount = article.viewCount;
    if (countView) {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.event.create({
          data: { type: EventType.view, articleId: article.id },
        });
        return tx.article.update({
          where: { id: article.id },
          data: { viewCount: { increment: 1 } },
          select: { viewCount: true },
        });
      });
      viewCount = updated.viewCount;
    }

    const hasAccess = canAccessArticlePdf(article, user);

    return {
      id: article.id,
      title: article.title,
      abstract: article.abstract,
      keywords: article.keywords,
      doiSample: article.doiSample,
      openAccess: article.openAccess,
      publishedAt: article.publishedAt,
      citationCount: article.citationCount,
      viewCount,
      downloadCount: article.downloadCount,
      hasAccess,
      authors: article.authors,
      subjects: article.subjects,
      issue: article.issue,
      file: article.file,
      references: article.references.map((ref) => ({
        id: ref.id,
        position: ref.position,
        rawText: ref.rawText,
        citedArticle: ref.citedArticle,
      })),
    };
  }
}
