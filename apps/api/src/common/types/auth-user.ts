import type { Role } from '../../generated/prisma/enums.js';

export interface UserRoleClaim {
  role: Role;
  venueId: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  hasSubscription: boolean;
  roles: UserRoleClaim[];
}

export interface JwtPayload {
  sub: string;
  email: string;
  type: 'access';
}
