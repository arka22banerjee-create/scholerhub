'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { ApiError, apiFetch } from '@/lib/api-client';
import type { RoleName, UserProfile, VenueType } from '@/lib/types';

interface AdminStats {
  users: { total: number; active: number; disabled: number; subscribers: number };
  venues: number;
  issues: number;
  subjects: number;
  articles: { total: number; openAccess: number; restricted: number };
  totals: { views: number; downloads: number; citations: number };
}

interface AdminUsersPage {
  items: UserProfile[];
  page: number;
  pageSize: number;
  total: number;
}

interface AdminVenue {
  id: string;
  slug: string;
  name: string;
  type: VenueType;
  description: string;
  _count: { issues: number; submissions: number };
}

interface AdminSubject {
  id: string;
  name: string;
  parentId: string | null;
  parent: { id: string; name: string } | null;
  _count: { articles: number; children: number };
}

type AdminTab = 'overview' | 'users' | 'venues' | 'subjects';

function AdminDashboardContent() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New venue state
  const [venueSlug, setVenueSlug] = useState('');
  const [venueName, setVenueName] = useState('');
  const [venueType, setVenueType] = useState<VenueType>('journal');
  const [venueDesc, setVenueDesc] = useState('');

  // New subject state
  const [subjectName, setSubjectName] = useState('');
  const [subjectParentId, setSubjectParentId] = useState('');

  // New user state
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserSub, setNewUserSub] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => apiFetch<AdminStats>('/admin/stats'),
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', userSearch],
    queryFn: () =>
      apiFetch<AdminUsersPage>(
        `/admin/users${userSearch ? `?search=${encodeURIComponent(userSearch)}` : ''}`,
      ),
    enabled: tab === 'users',
  });

  const venuesQuery = useQuery({
    queryKey: ['admin', 'venues'],
    queryFn: () => apiFetch<AdminVenue[]>('/admin/venues'),
    enabled: tab === 'venues' || tab === 'users',
  });

  const subjectsQuery = useQuery({
    queryKey: ['admin', 'subjects'],
    queryFn: () => apiFetch<AdminSubject[]>('/admin/subjects'),
    enabled: tab === 'subjects',
  });

  const createVenueMutation = useMutation({
    mutationFn: () =>
      apiFetch<AdminVenue>('/admin/venues', {
        method: 'POST',
        body: JSON.stringify({
          slug: venueSlug,
          name: venueName,
          type: venueType,
          description: venueDesc,
        }),
      }),
    onSuccess: () => {
      setVenueSlug('');
      setVenueName('');
      setVenueDesc('');
      setErrorMsg(null);
      setFeedback('Venue created.');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create venue');
    },
  });

  const createSubjectMutation = useMutation({
    mutationFn: () =>
      apiFetch<AdminSubject>('/admin/subjects', {
        method: 'POST',
        body: JSON.stringify({
          name: subjectName,
          parentId: subjectParentId || null,
        }),
      }),
    onSuccess: () => {
      setSubjectName('');
      setSubjectParentId('');
      setErrorMsg(null);
      setFeedback('Subject created.');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create subject');
    },
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiFetch<UserProfile>('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newUserName,
          email: newUserEmail,
          password: newUserPassword || undefined,
          hasSubscription: newUserSub,
          roles: [{ role: 'READER' }],
        }),
      }),
    onSuccess: () => {
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserSub(false);
      setErrorMsg(null);
      setFeedback('User created.');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create user');
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      status?: 'active' | 'disabled';
      hasSubscription?: boolean;
      roles?: Array<{ role: RoleName; venueId?: string | null }>;
    }) =>
      apiFetch<UserProfile>(`/admin/users/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: payload.status,
          hasSubscription: payload.hasSubscription,
          roles: payload.roles,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback('User updated.');
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (err) => {
      setFeedback(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to update user');
    },
  });

  function handleVenueSubmit(e: FormEvent) {
    e.preventDefault();
    createVenueMutation.mutate();
  }

  function handleSubjectSubmit(e: FormEvent) {
    e.preventDefault();
    createSubjectMutation.mutate();
  }

  function handleUserSubmit(e: FormEvent) {
    e.preventDefault();
    createUserMutation.mutate();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Administration</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage users, roles, venues, subjects, and portal metrics.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'users', label: 'Users & Roles' },
            { id: 'venues', label: 'Venues' },
            { id: 'subjects', label: 'Subjects' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              setFeedback(null);
              setErrorMsg(null);
              setTab(item.id);
            }}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium ${
              tab === item.id
                ? 'bg-slate-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
          {errorMsg}
        </div>
      )}

      {tab === 'overview' && (
        <div>
          {statsQuery.isLoading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-24 animate-pulse rounded-xl bg-slate-200" />
              ))}
            </div>
          ) : statsQuery.isError || !statsQuery.data ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              Unable to load statistics.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-medium uppercase text-slate-500">Users</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{statsQuery.data.users.total}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {statsQuery.data.users.active} active · {statsQuery.data.users.subscribers}{' '}
                  subscribers
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-medium uppercase text-slate-500">Articles</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {statsQuery.data.articles.total}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {statsQuery.data.articles.openAccess} open ·{' '}
                  {statsQuery.data.articles.restricted} restricted
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-medium uppercase text-slate-500">Catalogue</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{statsQuery.data.venues}</p>
                <p className="mt-1 text-xs text-slate-600">
                  venues · {statsQuery.data.issues} issues · {statsQuery.data.subjects} subjects
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-medium uppercase text-slate-500">Engagement</p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {statsQuery.data.totals.downloads}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  downloads · {statsQuery.data.totals.views} views ·{' '}
                  {statsQuery.data.totals.citations} citations
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-6">
          <form
            onSubmit={handleUserSubmit}
            className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-2 lg:grid-cols-5"
          >
            <input
              type="text"
              required
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              placeholder="Name"
              aria-label="New user name"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="email"
              required
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="Email"
              aria-label="New user email"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="password"
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
              placeholder="Password (optional)"
              aria-label="New user password"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={newUserSub}
                onChange={(e) => setNewUserSub(e.target.checked)}
              />
              <span>Subscriber</span>
            </label>
            <button
              type="submit"
              disabled={createUserMutation.isPending}
              className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Add user
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">Accounts</h2>
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Filter by name or email..."
                aria-label="Filter users"
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm sm:w-64"
              />
            </div>

            {usersQuery.isLoading ? (
              <div className="h-32 animate-pulse rounded bg-slate-100" />
            ) : !usersQuery.data || usersQuery.data.items.length === 0 ? (
              <p className="text-sm text-slate-600">No users found.</p>
            ) : (
              <div className="space-y-3">
                {usersQuery.data.items.map((u) => {
                  const isAdmin = u.roles.some((r) => r.role === 'ADMIN');
                  return (
                    <div
                      key={u.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {u.name}{' '}
                          <span className="text-xs font-normal text-slate-500">({u.email})</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Status: <span className="font-medium">{u.status}</span> · Roles:{' '}
                          {u.roles.map((r) => r.role).join(', ')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateUserMutation.mutate({
                              id: u.id,
                              hasSubscription: !u.hasSubscription,
                            })
                          }
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50"
                        >
                          {u.hasSubscription ? 'Revoke sub' : 'Grant sub'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateUserMutation.mutate({
                              id: u.id,
                              roles: isAdmin
                                ? u.roles.filter((r) => r.role !== 'ADMIN')
                                : [...u.roles, { role: 'ADMIN', venueId: null }],
                            })
                          }
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50"
                        >
                          {isAdmin ? 'Remove ADMIN' : 'Make ADMIN'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateUserMutation.mutate({
                              id: u.id,
                              status: u.status === 'active' ? 'disabled' : 'active',
                            })
                          }
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50"
                        >
                          {u.status === 'active' ? 'Disable' : 'Activate'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'venues' && (
        <div className="space-y-6">
          <form
            onSubmit={handleVenueSubmit}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-base font-semibold text-slate-900">Create venue</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                value={venueSlug}
                onChange={(e) => setVenueSlug(e.target.value)}
                placeholder="slug (e.g. journal-new-science)"
                aria-label="Venue slug"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              <input
                type="text"
                required
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                placeholder="Venue name"
                aria-label="Venue name"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              <select
                value={venueType}
                onChange={(e) => setVenueType(e.target.value as VenueType)}
                aria-label="Venue type"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="journal">Journal</option>
                <option value="conference">Conference</option>
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={venueDesc}
              onChange={(e) => setVenueDesc(e.target.value)}
              placeholder="Venue description"
              aria-label="Venue description"
              className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={createVenueMutation.isPending}
              className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Create venue
            </button>
          </form>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Existing venues</h2>
            {venuesQuery.isLoading ? (
              <div className="h-24 animate-pulse rounded bg-slate-100" />
            ) : (
              (venuesQuery.data ?? []).map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">{v.name}</p>
                    <p className="text-xs text-slate-600">
                      {v.slug} · {v.type} · {v._count.issues} issues
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'subjects' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSubjectSubmit}
            className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-3"
          >
            <input
              type="text"
              required
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="Subject name"
              aria-label="Subject name"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
            <select
              value={subjectParentId}
              onChange={(e) => setSubjectParentId(e.target.value)}
              aria-label="Parent subject"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">Top-level subject</option>
              {(subjectsQuery.data ?? [])
                .filter((s) => s.parentId === null)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    Parent: {s.name}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              disabled={createSubjectMutation.isPending}
              className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Create subject
            </button>
          </form>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-base font-semibold text-slate-900">Subjects</h2>
            {subjectsQuery.isLoading ? (
              <div className="h-24 animate-pulse rounded bg-slate-100" />
            ) : (
              (subjectsQuery.data ?? []).map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-slate-900">{s.name}</p>
                    <p className="text-xs text-slate-600">
                      {s.parent ? `Under ${s.parent.name}` : 'Top-level'} · {s._count.articles}{' '}
                      articles
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  return (
    <ProtectedRoute roles={['ADMIN']}>
      <AdminDashboardContent />
    </ProtectedRoute>
  );
}
