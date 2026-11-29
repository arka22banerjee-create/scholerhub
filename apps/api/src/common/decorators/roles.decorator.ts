import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../generated/prisma/enums.js';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const VENUE_SCOPE_KEY = 'venueScopeParam';
export const VenueScope = (paramName = 'venueId') => SetMetadata(VENUE_SCOPE_KEY, paramName);
