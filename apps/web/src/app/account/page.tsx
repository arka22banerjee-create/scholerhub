'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useAuth } from '@/components/auth/auth-provider';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { ApiError, apiFetch, setAccessToken } from '@/lib/api-client';
import type { UserProfile } from '@/lib/types';

const profileSchema = z.object({
  name: z.string().min(1, 'Name is required').max(120),
  affiliation: z.string().max(200).optional(),
  bio: z.string().max(2000).optional(),
});

type ProfileValues = z.infer<typeof profileSchema>;

function AccountForm() {
  const { user, refreshProfile, logout } = useAuth();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
  });

  useEffect(() => {
    if (user) {
      reset({
        name: user.name,
        affiliation: user.affiliation ?? '',
        bio: user.bio ?? '',
      });
    }
  }, [user, reset]);

  async function onSubmit(values: ProfileValues) {
    setSaved(false);
    setError(null);
    try {
      await apiFetch<UserProfile>('/me', {
        method: 'PATCH',
        body: JSON.stringify(values),
      });
      await refreshProfile();
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save profile');
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Account profile</h1>
        <p className="mt-1 text-sm text-slate-600">{user?.email}</p>

        <div className="mt-4 flex flex-wrap gap-2">
          {user?.roles.map((r, idx) => (
            <span
              key={`${r.role}-${r.venueId ?? idx}`}
              className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
            >
              {r.role}
            </span>
          ))}
          {user?.hasSubscription && (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              Subscriber
            </span>
          )}
        </div>

        {saved && (
          <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            Profile updated.
          </div>
        )}
        {error && (
          <div role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="acc-name" className="block text-sm font-medium text-slate-700">
              Full name
            </label>
            <input
              id="acc-name"
              type="text"
              {...register('name')}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name.message}</p>}
          </div>

          <div>
            <label htmlFor="acc-affiliation" className="block text-sm font-medium text-slate-700">
              Affiliation
            </label>
            <input
              id="acc-affiliation"
              type="text"
              {...register('affiliation')}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="acc-bio" className="block text-sm font-medium text-slate-700">
              Bio
            </label>
            <textarea
              id="acc-bio"
              rows={3}
              {...register('bio')}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {isSubmitting ? 'Saving...' : 'Save profile'}
          </button>
        </form>

        <div className="mt-8 border-t border-slate-200 pt-6">
          <h2 className="text-base font-semibold text-red-900">Delete account</h2>
          <p className="mt-1 text-xs text-slate-600">
            Anonymises your profile and revokes all active sessions while preserving published
            authorship records.
          </p>
          <button
            type="button"
            disabled={deleting}
            onClick={async () => {
              setError(null);
              setDeleting(true);
              try {
                await apiFetch('/me', { method: 'DELETE' });
                setAccessToken(null);
                await logout().catch(() => undefined);
                router.push('/');
              } catch (err) {
                setError(err instanceof ApiError ? err.message : 'Unable to delete account');
              } finally {
                setDeleting(false);
              }
            }}
            className="mt-3 rounded-md border border-red-300 px-3.5 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            {deleting ? 'Deleting...' : 'Delete my account'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AccountPage() {
  return (
    <ProtectedRoute>
      <AccountForm />
    </ProtectedRoute>
  );
}
