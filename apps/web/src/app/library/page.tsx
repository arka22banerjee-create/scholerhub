'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { ArticleCard } from '@/components/article-card';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { ApiError, apiFetch } from '@/lib/api-client';
import type { ArticleSummary } from '@/lib/types';

interface ReadingListItem {
  addedAt: string;
  article: ArticleSummary;
}

interface ReadingList {
  id: string;
  name: string;
  items: ReadingListItem[];
}

interface SavedSearch {
  id: string;
  name: string;
  query: Record<string, string | number | boolean>;
}

interface FollowedAuthor {
  id: string;
  name: string;
  affiliation: string | null;
  bio: string | null;
}

interface NotificationItem {
  id: string;
  type: string;
  message: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

function LibraryContent() {
  const queryClient = useQueryClient();
  const [newListName, setNewListName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const listsQuery = useQuery({
    queryKey: ['library', 'lists'],
    queryFn: () => apiFetch<ReadingList[]>('/me/lists'),
  });

  const searchesQuery = useQuery({
    queryKey: ['library', 'searches'],
    queryFn: () => apiFetch<SavedSearch[]>('/me/searches'),
  });

  const followsQuery = useQuery({
    queryKey: ['library', 'follows'],
    queryFn: () => apiFetch<FollowedAuthor[]>('/me/follows'),
  });

  const notificationsQuery = useQuery({
    queryKey: ['library', 'notifications'],
    queryFn: () =>
      apiFetch<{ items: NotificationItem[]; unreadCount: number }>('/me/notifications'),
  });

  const createListMutation = useMutation({
    mutationFn: () =>
      apiFetch<ReadingList>('/me/lists', {
        method: 'POST',
        body: JSON.stringify({ name: newListName }),
      }),
    onSuccess: () => {
      setNewListName('');
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['library', 'lists'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create list'),
  });

  const deleteListMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/me/lists/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['library', 'lists'] }),
  });

  const removeItemMutation = useMutation({
    mutationFn: ({ listId, articleId }: { listId: string; articleId: string }) =>
      apiFetch(`/me/lists/${listId}/items/${articleId}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['library', 'lists'] }),
  });

  const deleteSearchMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/me/searches/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['library', 'searches'] }),
  });

  const unfollowMutation = useMutation({
    mutationFn: (authorId: string) => apiFetch(`/me/follows/${authorId}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['library', 'follows'] }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/me/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ['library', 'notifications'] }),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/me/notifications/read-all', { method: 'POST' }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ['library', 'notifications'] }),
  });

  function handleCreateList(e: FormEvent) {
    e.preventDefault();
    if (!newListName.trim()) return;
    createListMutation.mutate();
  }

  function buildSearchUrl(query: Record<string, string | number | boolean>): string {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        params.set(k, String(v));
      }
    }
    const qs = params.toString();
    return qs ? `/search?${qs}` : '/search';
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">My Library</h1>
        <p className="mt-1 text-sm text-slate-600">
          Reading lists, saved searches, followed authors, and notifications.
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
          {errorMsg}
        </div>
      )}

      {/* Notifications */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">
            Notifications ({notificationsQuery.data?.unreadCount ?? 0} unread)
          </h2>
          {(notificationsQuery.data?.unreadCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => markAllReadMutation.mutate()}
              className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-50"
            >
              Mark all read
            </button>
          )}
        </div>
        {notificationsQuery.isLoading ? (
          <div className="mt-3 h-20 animate-pulse rounded bg-slate-100" />
        ) : !notificationsQuery.data || notificationsQuery.data.items.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No notifications yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {notificationsQuery.data.items.map((n) => (
              <li
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm ${
                  n.readAt ? 'border-slate-200 bg-white' : 'border-indigo-200 bg-indigo-50/50'
                }`}
              >
                <div>
                  <p className="text-slate-900">{n.message}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {new Date(n.createdAt).toLocaleString()}
                    {n.link && (
                      <>
                        {' · '}
                        <Link href={n.link} className="font-medium text-indigo-700 hover:underline">
                          Open
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                {!n.readAt && (
                  <button
                    type="button"
                    onClick={() => markReadMutation.mutate(n.id)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs hover:bg-slate-50"
                  >
                    Mark read
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Reading Lists */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">Reading Lists</h2>
          <form onSubmit={handleCreateList} className="flex gap-2">
            <input
              type="text"
              required
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="New list name"
              aria-label="New reading list name"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={createListMutation.isPending}
              className="rounded-md bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Create list
            </button>
          </form>
        </div>

        {listsQuery.isLoading ? (
          <div className="h-24 animate-pulse rounded bg-slate-100" />
        ) : !listsQuery.data || listsQuery.data.length === 0 ? (
          <p className="text-sm text-slate-600">Create a reading list to save articles.</p>
        ) : (
          <div className="space-y-4">
            {listsQuery.data.map((list) => (
              <div key={list.id} className="rounded-lg border border-slate-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">
                    {list.name} ({list.items.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => deleteListMutation.mutate(list.id)}
                    className="rounded border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
                  >
                    Delete list
                  </button>
                </div>
                {list.items.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-600">No articles saved in this list.</p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {list.items.map((item) => (
                      <div key={item.article.id} className="space-y-2">
                        <ArticleCard article={item.article} />
                        <button
                          type="button"
                          onClick={() =>
                            removeItemMutation.mutate({
                              listId: list.id,
                              articleId: item.article.id,
                            })
                          }
                          className="text-xs font-medium text-red-700 hover:underline"
                        >
                          Remove from {list.name}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Saved Searches */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-lg font-semibold text-slate-900">Saved Searches</h2>
          {searchesQuery.isLoading ? (
            <div className="mt-3 h-20 animate-pulse rounded bg-slate-100" />
          ) : !searchesQuery.data || searchesQuery.data.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">No saved searches yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {searchesQuery.data.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <Link
                    href={buildSearchUrl(s.query)}
                    className="font-medium text-indigo-700 hover:underline"
                  >
                    {s.name}
                  </Link>
                  <button
                    type="button"
                    onClick={() => deleteSearchMutation.mutate(s.id)}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Followed Authors */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-lg font-semibold text-slate-900">Followed Authors</h2>
          {followsQuery.isLoading ? (
            <div className="mt-3 h-20 animate-pulse rounded bg-slate-100" />
          ) : !followsQuery.data || followsQuery.data.length === 0 ? (
            <p className="mt-3 text-sm text-slate-600">You are not following any authors yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {followsQuery.data.map((author) => (
                <li
                  key={author.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <div>
                    <Link
                      href={`/authors/${author.id}`}
                      className="font-medium text-indigo-700 hover:underline"
                    >
                      {author.name}
                    </Link>
                    {author.affiliation && (
                      <p className="text-xs text-slate-600">{author.affiliation}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => unfollowMutation.mutate(author.id)}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50"
                  >
                    Unfollow
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default function LibraryPage() {
  return (
    <ProtectedRoute>
      <LibraryContent />
    </ProtectedRoute>
  );
}
