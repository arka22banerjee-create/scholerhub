import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { Role, TokenType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { USER_PROFILE_SELECT } from '../users/users.service.js';
import type {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto.js';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function generateRawToken(): string {
  return randomBytes(32).toString('base64url');
}

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    name: string;
    email: string;
    affiliation: string | null;
    bio: string | null;
    hasSubscription: boolean;
    status: string;
    createdAt: Date;
    roles: Array<{ role: Role; venueId: string | null }>;
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
  ) {}

  private async signAccessToken(userId: string, email: string): Promise<string> {
    return this.jwtService.signAsync(
      { sub: userId, email, type: 'access' },
      {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: '15m',
      },
    );
  }

  private async createRefreshToken(userId: string): Promise<string> {
    const raw = generateRawToken();
    await this.prisma.authToken.create({
      data: {
        userId,
        type: TokenType.refresh,
        tokenHash: hashToken(raw),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });
    return raw;
  }

  async register(dto: RegisterDto): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email already exists',
        details: {},
      });
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: dto.name.trim(),
          email,
          passwordHash,
          affiliation: dto.affiliation?.trim() || null,
          roles: {
            create: [
              { role: Role.READER, venueId: null },
              { role: Role.AUTHOR, venueId: null },
            ],
          },
        },
        select: USER_PROFILE_SELECT,
      });
      return created;
    });

    const accessToken = await this.signAccessToken(user.id, user.email);
    const refreshToken = await this.createRefreshToken(user.id);
    return { accessToken, refreshToken, user };
  }

  async login(dto: LoginDto): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        ...USER_PROFILE_SELECT,
        passwordHash: true,
      },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
        details: {},
      });
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
        details: {},
      });
    }

    if (user.status !== 'active') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'This account is disabled or deleted',
        details: {},
      });
    }

    const { passwordHash: _ignored, ...safeUser } = user;
    const accessToken = await this.signAccessToken(safeUser.id, safeUser.email);
    const refreshToken = await this.createRefreshToken(safeUser.id);
    return { accessToken, refreshToken, user: safeUser };
  }

  async refresh(rawToken: string | undefined): Promise<AuthSessionResult> {
    if (!rawToken) {
      throw new UnauthorizedException({
        code: 'MISSING_REFRESH_TOKEN',
        message: 'Refresh token is missing',
        details: {},
      });
    }

    const tokenHash = hashToken(rawToken);
    const existing = await this.prisma.authToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: USER_PROFILE_SELECT,
        },
      },
    });

    if (!existing || existing.type !== TokenType.refresh) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid refresh token',
        details: {},
      });
    }

    if (existing.usedAt !== null) {
      // Reuse of an already-rotated token revokes all of that user's refresh tokens.
      await this.prisma.authToken.updateMany({
        where: { userId: existing.userId, type: TokenType.refresh, usedAt: null },
        data: { usedAt: new Date() },
      });
      throw new UnauthorizedException({
        code: 'TOKEN_REUSE_DETECTED',
        message: 'Refresh token reuse detected; all sessions revoked',
        details: { revoked: true },
      });
    }

    if (existing.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_EXPIRED',
        message: 'Refresh token expired',
        details: {},
      });
    }

    if (existing.user.status !== 'active') {
      throw new UnauthorizedException({
        code: 'ACCOUNT_INACTIVE',
        message: 'Account is disabled or deleted',
        details: {},
      });
    }

    const newRawRefresh = generateRawToken();
    const now = new Date();
    const rotated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.authToken.updateMany({
        where: { id: existing.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claim.count === 0) {
        await tx.authToken.updateMany({
          where: { userId: existing.userId, type: TokenType.refresh, usedAt: null },
          data: { usedAt: now },
        });
        return false;
      }
      await tx.authToken.create({
        data: {
          userId: existing.userId,
          type: TokenType.refresh,
          tokenHash: hashToken(newRawRefresh),
          expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        },
      });
      return true;
    });

    if (!rotated) {
      throw new UnauthorizedException({
        code: 'TOKEN_REUSE_DETECTED',
        message: 'Refresh token reuse detected; all sessions revoked',
        details: { revoked: true },
      });
    }

    const accessToken = await this.signAccessToken(existing.user.id, existing.user.email);
    return {
      accessToken,
      refreshToken: newRawRefresh,
      user: existing.user,
    };
  }

  async logout(rawToken: string | undefined): Promise<{ ok: true }> {
    if (rawToken) {
      await this.prisma.authToken.updateMany({
        where: {
          tokenHash: hashToken(rawToken),
          type: TokenType.refresh,
          usedAt: null,
        },
        data: { usedAt: new Date() },
      });
    }
    return { ok: true };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, status: true },
    });

    if (user && user.status === 'active') {
      const rawToken = generateRawToken();
      const now = new Date();
      await this.prisma.$transaction(async (tx) => {
        await tx.authToken.updateMany({
          where: { userId: user.id, type: TokenType.reset, usedAt: null },
          data: { usedAt: now },
        });
        await tx.authToken.create({
          data: {
            userId: user.id,
            type: TokenType.reset,
            tokenHash: hashToken(rawToken),
            expiresAt: new Date(Date.now() + RESET_TTL_MS),
          },
        });
      });
      await this.mailService.sendPasswordReset(user.email, user.name, rawToken);
    }

    return {
      message: 'If an account with that email exists, a password reset link has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const tokenHash = hashToken(dto.token);
    const tokenRecord = await this.prisma.authToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: { id: true, status: true },
        },
      },
    });

    const now = new Date();
    if (
      !tokenRecord ||
      tokenRecord.type !== TokenType.reset ||
      tokenRecord.usedAt !== null ||
      tokenRecord.expiresAt <= now ||
      tokenRecord.user.status !== 'active'
    ) {
      throw new BadRequestException({
        code: 'INVALID_RESET_TOKEN',
        message: 'Reset token is invalid or expired',
        details: {},
      });
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const updated = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.authToken.updateMany({
        where: { id: tokenRecord.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claim.count === 0) {
        return false;
      }
      await tx.user.update({
        where: { id: tokenRecord.userId },
        data: { passwordHash },
      });
      await tx.authToken.updateMany({
        where: { userId: tokenRecord.userId, type: TokenType.refresh, usedAt: null },
        data: { usedAt: now },
      });
      return true;
    });

    if (!updated) {
      throw new BadRequestException({
        code: 'INVALID_RESET_TOKEN',
        message: 'Reset token has already been used',
        details: {},
      });
    }

    return { message: 'Password updated successfully.' };
  }
}
