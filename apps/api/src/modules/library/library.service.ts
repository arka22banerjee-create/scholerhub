import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../common/types/auth-user.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ARTICLE_SUMMARY_INCLUDE } from '../catalogue/catalogue.service.js';
import type { CreateSavedSearchDto } from './dto/library.dto.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class LibraryService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertListOwner(userId: string, listId: string) {
    if (!UUID_REGEX.test(listId)) {
      throw new NotFoundException({
        code: 'LIST_NOT_FOUND',
        message: 'Reading list not found',
        details: { listId },
      });
    }
    const list = await this.prisma.readingList.findUnique({
      where: { id: listId },
    });
    if (!list) {
      throw new NotFoundException({
        code: 'LIST_NOT_FOUND',
        message: 'Reading list not found',
        details: { listId },
      });
    }
    if (list.ownerId !== userId) {
      throw new ForbiddenException({
        code: 'LIST_FORBIDDEN',
        message: 'You do not own this reading list',
        details: {},
      });
    }
    return list;
  }

  async listReadingLists(userId: string) {
    return this.prisma.readingList.findMany({
      where: { ownerId: userId },
      orderBy: { name: 'asc' },
      include: {
        items: {
          orderBy: { addedAt: 'desc' },
          include: {
            article: { include: ARTICLE_SUMMARY_INCLUDE },
          },
        },
      },
    });
  }

  async getReadingList(userId: string, listId: string) {
    await this.assertListOwner(userId, listId);
    return this.prisma.readingList.findUniqueOrThrow({
      where: { id: listId },
      include: {
        items: {
          orderBy: { addedAt: 'desc' },
          include: {
            article: { include: ARTICLE_SUMMARY_INCLUDE },
          },
        },
      },
    });
  }

  async createReadingList(userId: string, name: string) {
    return this.prisma.readingList.create({
      data: {
        ownerId: userId,
        name: name.trim(),
      },
      include: {
        items: true,
      },
    });
  }

  async updateReadingList(userId: string, listId: string, name: string) {
    await this.assertListOwner(userId, listId);
    return this.prisma.readingList.update({
      where: { id: listId },
      data: { name: name.trim() },
    });
  }

  async deleteReadingList(userId: string, listId: string) {
    await this.assertListOwner(userId, listId);
    await this.prisma.readingList.delete({ where: { id: listId } });
    return { deleted: true };
  }

  async addListItem(userId: string, listId: string, articleId: string) {
    await this.assertListOwner(userId, listId);
    const article = await this.prisma.article.findUnique({
      where: { id: articleId },
      select: { id: true },
    });
    if (!article) {
      throw new NotFoundException({
        code: 'ARTICLE_NOT_FOUND',
        message: 'Article not found',
        details: { articleId },
      });
    }

    await this.prisma.listItem.upsert({
      where: { listId_articleId: { listId, articleId } },
      update: {},
      create: { listId, articleId },
    });

    return this.getReadingList(userId, listId);
  }

  async removeListItem(userId: string, listId: string, articleId: string) {
    await this.assertListOwner(userId, listId);
    await this.prisma.listItem.deleteMany({
      where: { listId, articleId },
    });
    return this.getReadingList(userId, listId);
  }

  async listSavedSearches(userId: string) {
    return this.prisma.savedSearch.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
  }

  async createSavedSearch(userId: string, dto: CreateSavedSearchDto) {
    return this.prisma.savedSearch.create({
      data: {
        userId,
        name: dto.name.trim(),
        query: dto.query as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async deleteSavedSearch(userId: string, id: string) {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException({
        code: 'SAVED_SEARCH_NOT_FOUND',
        message: 'Saved search not found',
        details: { id },
      });
    }
    const existing = await this.prisma.savedSearch.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({
        code: 'SAVED_SEARCH_NOT_FOUND',
        message: 'Saved search not found',
        details: { id },
      });
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException({
        code: 'SAVED_SEARCH_FORBIDDEN',
        message: 'You do not own this saved search',
        details: {},
      });
    }
    await this.prisma.savedSearch.delete({ where: { id } });
    return { deleted: true };
  }

  async listFollows(userId: string) {
    const follows = await this.prisma.follow.findMany({
      where: { followerId: userId },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            affiliation: true,
            bio: true,
          },
        },
      },
    });
    return follows.map((f) => f.author);
  }

  async followAuthor(userId: string, authorId: string) {
    if (userId === authorId) {
      throw new BadRequestException({
        code: 'CANNOT_FOLLOW_SELF',
        message: 'You cannot follow yourself',
        details: {},
      });
    }
    const target = await this.prisma.user.findUnique({
      where: { id: authorId },
      select: { id: true, status: true, name: true, affiliation: true, bio: true },
    });
    if (!target || target.status !== 'active') {
      throw new NotFoundException({
        code: 'AUTHOR_NOT_FOUND',
        message: 'Author not found',
        details: { authorId },
      });
    }
    await this.prisma.follow.upsert({
      where: { followerId_authorId: { followerId: userId, authorId } },
      update: {},
      create: { followerId: userId, authorId },
    });
    return { following: true, authorId };
  }

  async unfollowAuthor(userId: string, authorId: string) {
    await this.prisma.follow.deleteMany({
      where: { followerId: userId, authorId },
    });
    return { following: false, authorId };
  }

  async getAuthorProfile(authorId: string, viewer?: AuthUser | null) {
    if (!UUID_REGEX.test(authorId)) {
      throw new NotFoundException({
        code: 'AUTHOR_NOT_FOUND',
        message: 'Author not found',
        details: { authorId },
      });
    }

    const author = await this.prisma.user.findUnique({
      where: { id: authorId },
      select: {
        id: true,
        name: true,
        affiliation: true,
        bio: true,
        status: true,
        _count: { select: { followers: true } },
      },
    });
    if (!author || author.status === 'deleted') {
      throw new NotFoundException({
        code: 'AUTHOR_NOT_FOUND',
        message: 'Author not found',
        details: { authorId },
      });
    }

    const publications = await this.prisma.article.findMany({
      where: {
        authors: { some: { userId: authorId } },
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      include: ARTICLE_SUMMARY_INCLUDE,
    });

    const coAuthorCounts = new Map<
      string,
      { id: string; name: string; affiliation: string | null; count: number }
    >();
    let totalCitations = 0;
    let totalDownloads = 0;
    let totalViews = 0;

    for (const pub of publications) {
      totalCitations += pub.citationCount;
      totalDownloads += pub.downloadCount;
      totalViews += pub.viewCount;
      for (const co of pub.authors) {
        if (!co.userId || co.userId === authorId) continue;
        const existing = coAuthorCounts.get(co.userId);
        if (existing) {
          existing.count += 1;
        } else {
          coAuthorCounts.set(co.userId, {
            id: co.userId,
            name: co.name,
            affiliation: co.affiliation,
            count: 1,
          });
        }
      }
    }

    const coAuthors = Array.from(coAuthorCounts.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );

    const isFollowing = viewer
      ? Boolean(
          await this.prisma.follow.findUnique({
            where: { followerId_authorId: { followerId: viewer.id, authorId } },
            select: { authorId: true },
          }),
        )
      : false;

    return {
      id: author.id,
      name: author.name,
      affiliation: author.affiliation,
      bio: author.bio,
      followerCount: author._count.followers,
      isFollowing,
      metrics: {
        publicationCount: publications.length,
        totalCitations,
        totalDownloads,
        totalViews,
      },
      coAuthors,
      publications,
    };
  }
}
