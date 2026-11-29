export type RoleName = 'READER' | 'AUTHOR' | 'REVIEWER' | 'EDITOR' | 'ADMIN';

export interface UserRoleClaim {
  role: RoleName;
  venueId: string | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  affiliation: string | null;
  bio: string | null;
  hasSubscription: boolean;
  status: 'active' | 'disabled' | 'deleted';
  createdAt: string;
  roles: UserRoleClaim[];
}

export interface AuthSessionResponse {
  accessToken: string;
  user: UserProfile;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details: Record<string, unknown>;
}
