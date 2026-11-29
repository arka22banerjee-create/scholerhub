import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  extractBearerToken,
  type RequestWithAuth,
  resolveUserFromToken,
} from './jwt-auth.guard.js';

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const token = extractBearerToken(request);
    if (!token) {
      return true;
    }
    try {
      request.user = await resolveUserFromToken(
        token,
        this.jwtService,
        this.configService,
        this.prisma,
      );
    } catch {
      // Invalid or expired optional token is treated as unauthenticated guest on public routes
      request.user = undefined;
    }
    return true;
  }
}
