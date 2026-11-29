'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ArticleCard } from '@/components/article-card';
import { useAuth } from '@/components/auth/auth-provider';
import { apiFetch } from '@/lib/api-client';
import type { ArticleSummary } from '@/lib/types';

interface AuthorProfileResponse {
  id: string;
  name: string;
  affiliation: string | null;
  bio: string | null;
  followerCount: number;
  isFollowing: boolean;
  metrics: {
    publicationCount: number;
    totalCitations: number;
    totalDownloads: number;
    totalViews: number;
  };
  coAuthors: Array<{
    id: string;
    name: string;
    affiliation: string | null;
    count: number;
  }>;
  publications: ArticleSummary[];
}

function AuthorProfileContent() {
  const params = useParams<{ id: string }>();
  const authorId = params.id;
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ['author', authorId, user?.id ?? 'guest'],
    queryFn: () => apiFetch<AuthorProfileResponse>(`/authors/${encodeURIComponent(authorId)}`),
    enabled: Boolean(authorId),
  });

  const followMutation = useMutation({
    mutationFn: (currentlyFollowing: boolean) =>
      currentlyFollowing
        ? apiFetch(`/me/follows/${encodeURIComponent(authorId)}`, { method: 'DELETE' })
        : apiFetch('/me/follows', {
            method: 'POST',
            body: JSON.stringify({ authorId }),
          }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['author', authorId] });
      void queryClient.invalidateQueries({ queryKey: ['library', 'follows'] });
    },
  });

  if (profileQuery.isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      </div>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
          Author profile not found.
        </div>
      </div>
    );
  }

  const author = profileQuery.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{author.name}</h1>
            {author.affiliation && (
              <p className="mt-1 text-sm text-slate-600">{author.affiliation}</p>
            )}
            {author.bio && <p className="mt-3 text-sm text-slate-700">{author.bio}</p>}
            <p className="mt-2 text-xs text-slate-500">{author.followerCount} followers</p>
          </div>

          {user && user.id !== author.id && (
            <button
              type="button"
              disabled={followMutation.isPending}
              onClick={() => followMutation.mutate(author.isFollowing)}
              className={
                author.isFollowing
                  ? 'rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50'
                  : 'rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800'
              }
            >
              {author.isFollowing ? 'Following' : 'Follow author'}
            </button>
          )}
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Publications</p>
            <p className="text-lg font-bold text-slate-900">{author.metrics.publicationCount}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Citations</p>
            <p className="text-lg font-bold text-slate-900">{author.metrics.totalCitations}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Downloads</p>
            <p className="text-lg font-bold text-slate-900">{author.metrics.totalDownloads}</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Views</p>
            <p className="text-lg font-bold text-slate-900">{author.metrics.totalViews}</p>
          </div>
        </div>
      </div>

      {author.coAuthors.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">Co-authors</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {author.coAuthors.map((co) => (
              <Link
                key={co.id}
                href={`/authors/${co.id}`}
                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800 hover:bg-indigo-50 hover:text-indigo-800"
              >
                {co.name} ({co.count})
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-xl font-bold text-slate-900">Publications</h2>
        {author.publications.length === 0 ? (
          <p className="text-sm text-slate-600">No published articles yet.</p>
        ) : (
          <div className="space-y-4">
            {author.publications.map((pub) => (
              <ArticleCard key={pub.id} article={pub} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function AuthorProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-8">
          <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
        </div>
      }
    >
      <AuthorProfileContent />
    </Suspense>
  );
}
