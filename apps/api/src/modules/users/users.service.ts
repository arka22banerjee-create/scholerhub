import { Injectable, NotFoundException } from '@nestjs/common';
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
}
