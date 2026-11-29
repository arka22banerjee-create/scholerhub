'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from './auth/auth-provider';

export function SiteHeader() {
  const { user, isLoading, hasRole, logout } = useAuth();
  const router = useRouter();

  async function handleLogout() {
    await logout();
    router.push('/');
  }

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-6">
          <Link href="/" className="text-lg font-bold tracking-tight text-slate-900">
            ScholarHub
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-4 text-sm text-slate-700">
            <Link href="/search" className="hover:text-slate-950">
              Search
            </Link>
            <Link href="/venues" className="hover:text-slate-950">
              Venues
            </Link>
            {user && (
              <Link href="/library" className="hover:text-slate-950">
                Library
              </Link>
            )}
            {hasRole('AUTHOR') && (
              <Link href="/dashboard/submissions" className="hover:text-slate-950">
                Submissions
              </Link>
            )}
            {hasRole('REVIEWER') && (
              <Link href="/dashboard/reviews" className="hover:text-slate-950">
                Reviews
              </Link>
            )}
            {hasRole('EDITOR') && (
              <Link href="/dashboard/editor" className="hover:text-slate-950">
                Editor
              </Link>
            )}
            {hasRole('ADMIN') && (
              <Link href="/admin" className="font-medium text-indigo-700 hover:text-indigo-900">
                Admin
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3 text-sm">
          {isLoading ? (
            <span className="text-slate-500">Checking session...</span>
          ) : user ? (
            <>
              <Link href="/account" className="font-medium text-slate-800 hover:underline">
                {user.name}
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
              >
                Register
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
