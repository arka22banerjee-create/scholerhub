import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ArticleCard } from '@/components/article-card';
import { fetchPublicApi } from '@/lib/server-api';
import type { IssueDetail } from '@/lib/types';

async function IssueContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const issue = await fetchPublicApi<IssueDetail>(`/issues/${encodeURIComponent(id)}`);
  if (!issue) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <Link href="/venues" className="hover:underline">
          Venues
        </Link>
        <span>/</span>
        <Link href={`/venues/${issue.venue.slug}`} className="hover:underline">
          {issue.venue.name}
        </Link>
        <span>/</span>
        <span>
          Vol. {issue.volume}, No. {issue.number} ({issue.year})
        </span>
      </nav>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <p className="text-xs font-medium uppercase tracking-wide text-indigo-700">
          {issue.venue.name}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Volume {issue.volume}, Number {issue.number} ({issue.year})
        </h1>
        <p className="mt-1 text-sm text-slate-600">{issue.articles.length} published articles</p>
      </div>

      {issue.articles.length === 0 ? (
        <p className="text-sm text-slate-600">No articles in this issue yet.</p>
      ) : (
        <div className="space-y-4">
          {issue.articles.map((article) => (
            <ArticleCard key={article.id} article={article} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function IssuePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-slate-200" />}>
        <IssueContent params={params} />
      </Suspense>
    </div>
  );
}
