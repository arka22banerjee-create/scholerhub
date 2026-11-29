'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { ArticleCard } from '@/components/article-card';
import { ApiError, apiFetch } from '@/lib/api-client';
import type { ArticleSummary } from '@/lib/types';

type FieldOption = 'title' | 'author' | 'abstract' | 'keywords' | 'fullText';
type OperatorOption = 'AND' | 'OR' | 'NOT';

interface QueryRow {
  field: FieldOption;
  term: string;
  operator: OperatorOption;
}

interface AdvancedSearchResult {
  items: ArticleSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export default function AdvancedSearchPage() {
  const [rows, setRows] = useState<QueryRow[]>([
    { field: 'title', term: '', operator: 'AND' },
    { field: 'abstract', term: '', operator: 'AND' },
  ]);
  const [page, setPage] = useState(1);

  const searchMutation = useMutation({
    mutationFn: ({ targetPage }: { targetPage: number }) =>
      apiFetch<AdvancedSearchResult>('/search/advanced', {
        method: 'POST',
        body: JSON.stringify({
          rows: rows.filter((r) => r.term.trim().length > 0),
          page: targetPage,
        }),
        skipAuthRetry: true,
      }),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    searchMutation.mutate({ targetPage: 1 });
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    searchMutation.mutate({ targetPage: nextPage });
  }

  const validRowCount = rows.filter((r) => r.term.trim().length > 0).length;
  const totalPages = searchMutation.data
    ? Math.max(1, Math.ceil(searchMutation.data.total / searchMutation.data.pageSize))
    : 1;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Advanced Search</h1>
          <p className="mt-1 text-sm text-slate-600">
            Combine field-specific terms with boolean operators evaluated top to bottom.
          </p>
        </div>
        <Link href="/search" className="text-sm font-medium text-indigo-700 hover:underline">
          Standard search
        </Link>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        {rows.map((row, idx) => (
          <div
            key={idx}
            className="grid gap-2 sm:grid-cols-[110px_160px_1fr_auto]"
          >
            <select
              aria-label={`Row ${idx + 1} operator`}
              value={row.operator}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) =>
                    i === idx ? { ...r, operator: e.target.value as OperatorOption } : r,
                  ),
                )
              }
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="AND">AND</option>
              <option value="OR">OR</option>
              <option value="NOT">NOT</option>
            </select>

            <select
              aria-label={`Row ${idx + 1} field`}
              value={row.field}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) =>
                    i === idx ? { ...r, field: e.target.value as FieldOption } : r,
                  ),
                )
              }
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="title">Title</option>
              <option value="author">Author</option>
              <option value="abstract">Abstract</option>
              <option value="keywords">Keywords</option>
              <option value="fullText">Full text</option>
            </select>

            <input
              type="text"
              value={row.term}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === idx ? { ...r, term: e.target.value } : r)),
                )
              }
              placeholder="Enter search term..."
              aria-label={`Row ${idx + 1} term`}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />

            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Remove
              </button>
            )}
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            disabled={rows.length >= 10}
            onClick={() =>
              setRows((prev) => [...prev, { field: 'keywords', term: '', operator: 'AND' }])
            }
            className="rounded-md border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Add row
          </button>
          <button
            type="submit"
            disabled={validRowCount === 0 || searchMutation.isPending}
            className="rounded-md bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {searchMutation.isPending ? 'Searching...' : 'Run query'}
          </button>
        </div>
      </form>

      {searchMutation.isError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {searchMutation.error instanceof ApiError
            ? searchMutation.error.message
            : 'Search failed.'}
        </div>
      )}

      {searchMutation.data && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {searchMutation.data.total} result{searchMutation.data.total === 1 ? '' : 's'}
          </p>
          {searchMutation.data.items.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
              No articles matched this boolean query.
            </div>
          ) : (
            <>
              <div className="space-y-4">
                {searchMutation.data.items.map((article) => (
                  <ArticleCard key={article.id} article={article} />
                ))}
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                <span className="text-slate-600">
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => changePage(page - 1)}
                    className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => changePage(page + 1)}
                    className="rounded border border-slate-300 px-3 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
