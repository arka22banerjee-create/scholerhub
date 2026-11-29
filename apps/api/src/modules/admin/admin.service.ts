import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma, Role, TokenType, UserStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { USER_PROFILE_SELECT } from '../users/users.service.js';
import type {
  AdminCreateSubjectDto,
  AdminCreateUserDto,
  AdminCreateVenueDto,
  AdminRoleInputDto,
  AdminUpdateSubjectDto,
  AdminUpdateUserDto,
  AdminUpdateVenueDto,
  AdminUsersQueryDto,
} from './dto/admin.dto.js';

const PAGE_SIZE = 20;

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats() {
    const [
      totalUsers,
      activeUsers,
      disabledUsers,
      subscribers,
      venues,
      issues,
      subjects,
      totalArticles,
      openAccessArticles,
      aggregates,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { status: UserStatus.active } }),
      this.prisma.user.count({ where: { status: UserStatus.disabled } }),
      this.prisma.user.count({ where: { hasSubscription: true } }),
      this.prisma.venue.count(),
      this.prisma.issue.count(),
      this.prisma.subject.count(),
      this.prisma.article.count(),
      this.prisma.article.count({ where: { openAccess: true } }),
      this.prisma.article.aggregate({
        _sum: { viewCount: true, downloadCount: true, citationCount: true },
      }),
    ]);

    return {
      users: {
        total: totalUsers,
        active: activeUsers,
        disabled: disabledUsers,
        subscribers,
      },
      venues,
      issues,
      subjects,
      articles: {
        total: totalArticles,
        openAccess: openAccessArticles,
        restricted: totalArticles - openAccessArticles,
      },
      totals: {
        views: aggregates._sum.viewCount ?? 0,
        downloads: aggregates._sum.downloadCount ?? 0,
        citations: aggregates._sum.citationCount ?? 0,
      },
    };
  }

  private normalizeRoles(roles: AdminRoleInputDto[]): Array<{ role: Role; venueId: string | null }> {
    const seen = new Set<string>();
    const normalized: Array<{ role: Role; venueId: string | null }> = [];
    for (const item of roles) {
      const venueId = item.role === Role.EDITOR ? (item.venueId ?? null) : null;
      if (item.role === Role.EDITOR && !venueId) {
        throw new BadRequestException({
          code: 'VENUE_REQUIRED_FOR_EDITOR',
          message: 'EDITOR role requires a venueId',
          details: {},
        });
      }
      const key = `${item.role}:${venueId ?? 'global'}`;
      if (!seen.has(key)) {
        seen.add(key);
        normalized.push({ role: item.role, venueId });
      }
    }
    return normalized;
  }

  async listUsers(query: AdminUsersQueryDto) {
    const page = query.page ?? 1;
    const search = query.search?.trim();
    const where: Prisma.UserWhereInput = search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};

    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: USER_PROFILE_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: PAGE_SIZE,
        skip: (page - 1) * PAGE_SIZE,
      }),
    ]);

    return { items, page, pageSize: PAGE_SIZE, total };
  }

  async createUser(actorId: string, dto: AdminCreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'A user with this email already exists',
        details: {},
      });
    }

    const roles = this.normalizeRoles(dto.roles ?? [{ role: Role.READER, venueId: null }]);
    const passwordHash = dto.password
      ? await argon2.hash(dto.password, { type: argon2.argon2id })
      : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: dto.name.trim(),
          email,
          passwordHash,
          affiliation: dto.affiliation?.trim() || null,
          hasSubscription: dto.hasSubscription ?? false,
          status: dto.status ?? UserStatus.active,
          roles: {
            create: roles,
          },
        },
        select: USER_PROFILE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'admin.user.create',
          entity: 'User',
          entityId: user.id,
          details: { email: user.email, roles },
        },
      });
      return user;
    });

    return created;
  }

  async updateUser(actorId: string, userId: string, dto: AdminUpdateUserDto) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: true },
    });
    if (!target) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found',
        details: { userId },
      });
    }

    const normalizedRoles = dto.roles ? this.normalizeRoles(dto.roles) : undefined;
    const nextStatus = dto.status ?? target.status;
    const targetWasAdmin = target.roles.some((r) => r.role === Role.ADMIN);
    const targetWillRemainActiveAdmin =
      nextStatus === UserStatus.active &&
      (normalizedRoles
        ? normalizedRoles.some((r) => r.role === Role.ADMIN)
        : targetWasAdmin);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (targetWasAdmin && target.status === UserStatus.active && !targetWillRemainActiveAdmin) {
        const otherAdmins = await tx.user.count({
          where: {
            id: { not: userId },
            status: UserStatus.active,
            roles: { some: { role: Role.ADMIN } },
          },
        });
        if (otherAdmins === 0) {
          throw new ConflictException({
            code: 'LAST_ADMIN_PROTECTED',
            message: 'Cannot remove or disable the last active admin',
            details: {},
          });
        }
      }

      if (normalizedRoles) {
        await tx.userRole.deleteMany({ where: { userId } });
        if (normalizedRoles.length > 0) {
          await tx.userRole.createMany({
            data: normalizedRoles.map((r) => ({
              userId,
              role: r.role,
              venueId: r.venueId,
            })),
          });
        }
      }

      if (nextStatus !== UserStatus.active) {
        await tx.authToken.updateMany({
          where: { userId, type: TokenType.refresh, usedAt: null },
          data: { usedAt: new Date() },
        });
      }

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.affiliation !== undefined ? { affiliation: dto.affiliation.trim() || null } : {}),
          ...(dto.hasSubscription !== undefined ? { hasSubscription: dto.hasSubscription } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
        select: USER_PROFILE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'admin.user.update',
          entity: 'User',
          entityId: userId,
          details: {
            status: user.status,
            hasSubscription: user.hasSubscription,
            roles: user.roles,
          },
        },
      });

      return user;
    });

    return updated;
  }

  async listVenues() {
    return this.prisma.venue.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { issues: true, submissions: true } },
      },
    });
  }

  async createVenue(actorId: string, dto: AdminCreateVenueDto) {
    const slug = dto.slug.trim().toLowerCase();
    const existing = await this.prisma.venue.findUnique({ where: { slug }, select: { id: true } });
    if (existing) {
      throw new ConflictException({
        code: 'VENUE_SLUG_TAKEN',
        message: 'A venue with this slug already exists',
        details: { slug },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const venue = await tx.venue.create({
        data: {
          slug,
          name: dto.name.trim(),
          type: dto.type,
          description: dto.description.trim(),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'admin.venue.create',
          entity: 'Venue',
          entityId: venue.id,
          details: { slug: venue.slug, name: venue.name, type: venue.type },
        },
      });
      return venue;
    });
  }

  async updateVenue(actorId: string, venueId: string, dto: AdminUpdateVenueDto) {
    const existing = await this.prisma.venue.findUnique({ where: { id: venueId } });
    if (!existing) {
      throw new NotFoundException({
        code: 'VENUE_NOT_FOUND',
        message: 'Venue not found',
        details: { venueId },
      });
    }

    const nextSlug = dto.slug?.trim().toLowerCase();
    if (nextSlug && nextSlug !== existing.slug) {
      const collision = await this.prisma.venue.findUnique({ where: { slug: nextSlug } });
      if (collision) {
        throw new ConflictException({
          code: 'VENUE_SLUG_TAKEN',
          message: 'A venue with this slug already exists',
          details: { slug: nextSlug },
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const venue = await tx.venue.update({
        where: { id: venueId },
        data: {
          ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'admin.venue.update',
          entity: 'Venue',
          entityId: venue.id,
          details: { slug: venue.slug, name: venue.name, type: venue.type },
        },
      });
      return venue;
    });
  }

  async listSubjects() {
    return this.prisma.subject.findMany({
      orderBy: { name: 'asc' },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { articles: true, children: true } },
      },
    });
  }

  async createSubject(actorId: string, dto: AdminCreateSubjectDto) {
    const name = dto.name.trim();
    const existing = await this.prisma.subject.findUnique({ where: { name }, select: { id: true } });
    if (existing) {
      throw new ConflictException({
        code: 'SUBJECT_EXISTS',
        message: 'A subject with this name already exists',
        details: { name },
      });
    }

    if (dto.parentId) {
      const parent = await this.prisma.subject.findUnique({ where: { id: dto.parentId } });
      if (!parent) {
        throw new NotFoundException({
          code: 'PARENT_SUBJECT_NOT_FOUND',
          message: 'Parent subject not found',
          details: { parentId: dto.parentId },
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const subject = await tx.subject.create({
        data: {
          name,
          parentId: dto.parentId ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'admin.subject.create',
          entity: 'Subject',
          entityId: subject.id,
          details: { name: subject.name, parentId: subject.parentId },
        },
      });
      return subject;
    });
  }

  async updateSubject(actorId: string, subjectId: string, dto: AdminUpdateSubjectDto) {
    const existing = await this.prisma.subject.findUnique({ where: { id: subjectId } });
    if (!existing) {
      throw new NotFoundException({
        code: 'SUBJECT_NOT_FOUND',
        message: 'Subject not found',
        details: { subjectId },
      });
    }

    if (dto.parentId === subjectId) {
      throw new BadRequestException({
        code: 'INVALID_PARENT_SUBJECT',
        message: 'A subject cannot be its own parent',
        details: {},
      });
    }

    const nextName = dto.name?.trim();
    if (nextName && nextName !== existing.name) {
      const collision = await this.prisma.subject.findUnique({ where: { name: nextName } });
      if (collision) {
        throw new ConflictException({
          code: 'SUBJECT_EXISTS',
          message: 'A subject with this name already exists',
          details: { name: nextName },
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const subject = await tx.subject.update({
        where: { id: subjectId },
        data: {
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'admin.subject.update',
          entity: 'Subject',
          entityId: subject.id,
          details: { name: subject.name, parentId: subject.parentId },
        },
      });
      return subject;
    });
  }
}
