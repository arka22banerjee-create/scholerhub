'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useAuth } from '@/components/auth/auth-provider';
import { apiFetch } from '@/lib/api-client';
import type { ArticleDetail } from '@/lib/types';

interface ArticleActionsProps {
  articleId: string;
  initialHasAccess: boolean;
  openAccess: boolean;
}

export function ArticleActions({
  articleId,
  initialHasAccess,
  openAccess,
}: ArticleActionsProps) {
  const { user, isLoading: authLoading } = useAuth();

  const { data: authedDetail } = useQuery({
    queryKey: ['article-access', articleId, user?.id],
    queryFn: () => apiFetch<ArticleDetail>(`/articles/${articleId}?countView=false`),
    enabled: !openAccess && !authLoading && Boolean(user),
  });

  const hasAccess = openAccess
    ? true
    : user
      ? (authedDetail?.hasAccess ?? initialHasAccess)
      : false;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="text-base font-semibold text-slate-900">Full-Text PDF</h2>
      {hasAccess ? (
        <p className="mt-2 text-sm text-slate-600">
          Access granted ({openAccess ? 'Open Access' : 'Authorized account'}). PDF viewer and
          citation export controls will load here.
        </p>
      ) : (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-medium">Subscriber or author access required</p>
          <p className="mt-1 text-amber-900">
            This paper is restricted to active subscribers, linked authors, venue editors, and
            admins.
          </p>
          {!user && (
            <Link
              href={`/login?next=${encodeURIComponent(`/articles/${articleId}`)}`}
              className="mt-3 inline-block rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Sign in to access
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
