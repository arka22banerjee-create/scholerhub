import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/enums.js';
import { ROLES_KEY, VENUE_SCOPE_KEY } from '../decorators/roles.decorator.js';
import type { RequestWithAuth } from './jwt-auth.guard.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Insufficient permissions',
        details: {},
      });
    }

    const venueScopeKey = this.reflector.getAllAndOverride<string | undefined>(VENUE_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const paramVenueId = venueScopeKey
      ? readVenueId(request, venueScopeKey)
      : readVenueId(request, 'venueId');

    const hasPermission = requiredRoles.some((requiredRole) => {
      if (requiredRole === Role.EDITOR) {
        if (paramVenueId) {
          return user.roles.some(
            (r) => r.role === Role.EDITOR && r.venueId === paramVenueId,
          );
        }
        return user.roles.some((r) => r.role === Role.EDITOR && r.venueId !== null);
      }
      return user.roles.some((r) => r.role === requiredRole);
    });

    if (!hasPermission) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action',
        details: {},
      });
    }

    return true;
  }
}

function readVenueId(request: RequestWithAuth, key: string): string | undefined {
  const fromParams = request.params?.[key];
  if (typeof fromParams === 'string' && fromParams.length > 0) return fromParams;

  const body = request.body as Record<string, unknown> | undefined;
  if (body && typeof body[key] === 'string' && body[key].length > 0) {
    return body[key];
  }

  const fromQuery = request.query?.[key];
  if (typeof fromQuery === 'string' && fromQuery.length > 0) return fromQuery;

  return undefined;
}
