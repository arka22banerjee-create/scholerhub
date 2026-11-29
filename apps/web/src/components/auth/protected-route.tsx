'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import type { RoleName } from '@/lib/types';
import { useAuth } from './auth-provider';

interface ProtectedRouteProps {
  children: ReactNode;
  roles?: RoleName[];
}

export function ProtectedRoute({ children, roles }: ProtectedRouteProps) {
  const { user, isLoading, hasRole } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || '/')}`);
    }
  }, [isLoading, user, router, pathname]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12" role="status" aria-live="polite">
        <div className="h-6 w-48 animate-pulse rounded bg-slate-200" />
        <div className="mt-4 h-32 animate-pulse rounded-lg bg-slate-100" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center">
        <p className="text-sm text-slate-600">Redirecting to sign in...</p>
      </div>
    );
  }

  if (roles && roles.length > 0 && !roles.some((role) => hasRole(role))) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="rounded-lg border border-red-200 bg-red-50 p-6">
          <h1 className="text-lg font-semibold text-red-900">Access denied</h1>
          <p className="mt-2 text-sm text-red-800">
            Your account does not have permission to view this page.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block text-sm font-medium text-red-900 underline"
          >
            Return home
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
