import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser, JwtPayload } from '../types/auth-user.js';

export interface RequestWithAuth extends Request {
  user?: AuthUser;
}

export async function resolveUserFromToken(
  token: string,
  jwtService: JwtService,
  configService: ConfigService,
  prisma: PrismaService,
): Promise<AuthUser> {
  let payload: JwtPayload;
  try {
    payload = await jwtService.verifyAsync<JwtPayload>(token, {
      secret: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  } catch {
    throw new UnauthorizedException({
      code: 'INVALID_TOKEN',
      message: 'Invalid or expired access token',
      details: {},
    });
  }

  if (payload.type !== 'access' || !payload.sub) {
    throw new UnauthorizedException({
      code: 'INVALID_TOKEN',
      message: 'Invalid access token payload',
      details: {},
    });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      email: true,
      name: true,
      hasSubscription: true,
      status: true,
      roles: {
        select: { role: true, venueId: true },
      },
    },
  });

  if (!user || user.status !== 'active') {
    throw new UnauthorizedException({
      code: 'ACCOUNT_INACTIVE',
      message: 'Account is disabled or no longer active',
      details: {},
    });
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    hasSubscription: user.hasSubscription,
    roles: user.roles,
  };
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.authorization;
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException({
        code: 'MISSING_TOKEN',
        message: 'Authentication required',
        details: {},
      });
    }
    request.user = await resolveUserFromToken(
      token,
      this.jwtService,
      this.configService,
      this.prisma,
    );
    return true;
  }
}
