import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Role, UserStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { UpdateMeDto } from './dto/update-me.dto.js';

export const USER_PROFILE_SELECT = {
  id: true,
  name: true,
  email: true,
  affiliation: true,
  bio: true,
  hasSubscription: true,
  status: true,
  createdAt: true,
  roles: {
    select: {
      role: true,
      venueId: true,
    },
  },
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: USER_PROFILE_SELECT,
    });
    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'User not found',
        details: {},
      });
    }
    return user;
  }

  async updateMe(userId: string, dto: UpdateMeDto) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.affiliation !== undefined ? { affiliation: dto.affiliation.trim() || null } : {}),
        ...(dto.bio !== undefined ? { bio: dto.bio.trim() || null } : {}),
      },
      select: USER_PROFILE_SELECT,
    });
    return user;
  }

  async deleteMe(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: userId },
        include: { roles: true },
      });
      if (!target || target.status === UserStatus.deleted) {
        throw new NotFoundException({
          code: 'USER_NOT_FOUND',
          message: 'User not found',
          details: {},
        });
      }

      const isActiveAdmin =
        target.status === UserStatus.active &&
        target.roles.some((r) => r.role === Role.ADMIN);
      if (isActiveAdmin) {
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
            message: 'Cannot delete the last active admin',
            details: {},
          });
        }
      }

      const now = new Date();
      await tx.authToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      });
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.follow.deleteMany({ where: { OR: [{ followerId: userId }, { authorId: userId }] } });
      await tx.readingList.deleteMany({ where: { ownerId: userId } });
      await tx.savedSearch.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });

      await tx.user.update({
        where: { id: userId },
        data: {
          name: 'Deleted User',
          email: `deleted-${userId}@anonymised.invalid`,
          passwordHash: null,
          affiliation: null,
          bio: null,
          hasSubscription: false,
          status: UserStatus.deleted,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'user.delete_self',
          entity: 'User',
          entityId: userId,
          details: {},
        },
      });

      return { deleted: true };
    });
  }
}
