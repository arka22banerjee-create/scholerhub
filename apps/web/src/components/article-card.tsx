'use client';

import Link from 'next/link';
import type { ArticleSummary } from '@/lib/types';

interface ArticleCardProps {
  article: ArticleSummary;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  selectionDisabled?: boolean;
}

export function ArticleCard({
  article,
  selected = false,
  onToggleSelect,
  selectionDisabled = false,
}: ArticleCardProps) {
  const year = new Date(article.publishedAt).getUTCFullYear();

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={
              article.openAccess
                ? 'rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800 ring-1 ring-emerald-200'
                : 'rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200'
            }
          >
            {article.openAccess ? 'Open Access' : 'Subscriber / Restricted'}
          </span>
          <Link
            href={`/venues/${article.issue.venue.slug}`}
            className="font-medium text-indigo-700 hover:underline"
          >
            {article.issue.venue.name}
          </Link>
          <span className="text-slate-500">
            Vol. {article.issue.volume}, No. {article.issue.number} ({year})
          </span>
        </div>

        {onToggleSelect && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={selected}
              disabled={!selected && selectionDisabled}
              onChange={() => onToggleSelect(article.id)}
              className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-2 focus:ring-slate-900"
              aria-label={`Select ${article.title} for citation export`}
            />
            <span>Cite</span>
          </label>
        )}
      </div>

      <h2 className="mt-2.5 text-lg font-semibold leading-snug text-slate-900">
        <Link href={`/articles/${article.id}`} className="hover:text-indigo-700 hover:underline">
          {article.title}
        </Link>
      </h2>

      <p className="mt-1.5 text-sm text-slate-700">
        {article.authors.map((a) => a.name).join(', ')}
      </p>

      <p className="mt-2 line-clamp-2 text-sm text-slate-600">{article.abstract}</p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
        <span>Sample DOI: {article.doiSample}</span>
        <div className="flex flex-wrap items-center gap-3">
          <span>{article.citationCount} citations</span>
          <span>{article.downloadCount} downloads</span>
          <span>{article.viewCount} views</span>
        </div>
      </div>
    </article>
  );
}
