import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/enums.js';
import { RolesGuard } from './roles.guard.js';

function createContext(user: unknown, params: Record<string, string> = {}) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user, params, body: {}, query: {} }),
    }),
  } as never;
}

describe('RolesGuard', () => {
  it('allows global role when matched', () => {
    const reflector = {
      getAllAndOverride: vi
        .fn()
        .mockReturnValueOnce([Role.ADMIN])
        .mockReturnValueOnce(undefined),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    expect(
      guard.canActivate(
        createContext({
          id: 'u1',
          roles: [{ role: Role.ADMIN, venueId: null }],
        }),
      ),
    ).toBe(true);
  });

  it('enforces venue scope for EDITOR', () => {
    const reflector = {
      getAllAndOverride: vi
        .fn()
        .mockReturnValue([Role.EDITOR])
        .mockReturnValueOnce([Role.EDITOR])
        .mockReturnValueOnce('venueId')
        .mockReturnValueOnce([Role.EDITOR])
        .mockReturnValueOnce('venueId'),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    const user = {
      id: 'u2',
      roles: [{ role: Role.EDITOR, venueId: 'venue-1' }],
    };

    expect(guard.canActivate(createContext(user, { venueId: 'venue-1' }))).toBe(true);
    expect(() => guard.canActivate(createContext(user, { venueId: 'venue-2' }))).toThrow(
      ForbiddenException,
    );
  });
});
