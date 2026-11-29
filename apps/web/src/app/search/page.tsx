'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { ArticleCard } from '@/components/article-card';
import { useAuth } from '@/components/auth/auth-provider';
import { apiFetch } from '@/lib/api-client';
import type { SearchResponse } from '@/lib/types';

function SearchFiltersPanel({
  data,
  typeFilter,
  venueFilter,
  subjectFilter,
  openAccessFilter,
  yearFrom,
  yearTo,
  onUpdate,
  onClear,
}: {
  data: SearchResponse | undefined;
  typeFilter: string;
  venueFilter: string;
  subjectFilter: string;
  openAccessFilter: string;
  yearFrom: string;
  yearTo: string;
  onUpdate: (updates: Record<string, string>) => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">Filters</h2>
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-medium text-indigo-700 hover:underline"
        >
          Reset all
        </button>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Access</h3>
        <div className="mt-2 space-y-1.5 text-sm">
          {[
            { value: '', label: 'All articles', count: undefined },
            { value: 'true', label: 'Open Access', count: data?.facets.openAccess.open },
            { value: 'false', label: 'Subscriber / Restricted', count: data?.facets.openAccess.restricted },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => onUpdate({ openAccess: opt.value })}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left ${
                openAccessFilter === opt.value
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{opt.label}</span>
              {opt.count !== undefined && <span className="text-xs opacity-80">{opt.count}</span>}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Venue Type</h3>
        <div className="mt-2 space-y-1.5 text-sm">
          <button
            type="button"
            onClick={() => onUpdate({ type: '' })}
            className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left ${
              typeFilter === '' ? 'bg-slate-900 font-medium text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span>All types</span>
          </button>
          {(data?.facets.types ?? []).map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => onUpdate({ type: typeFilter === t.type ? '' : t.type })}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left capitalize ${
                typeFilter === t.type
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{t.type}</span>
              <span className="text-xs opacity-80">{t.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Year Range</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="filter-year-from" className="block text-xs text-slate-600">
              From
            </label>
            <input
              id="filter-year-from"
              type="number"
              min={1900}
              max={2100}
              value={yearFrom}
              onChange={(e) => onUpdate({ yearFrom: e.target.value })}
              placeholder="2022"
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="filter-year-to" className="block text-xs text-slate-600">
              To
            </label>
            <input
              id="filter-year-to"
              type="number"
              min={1900}
              max={2100}
              value={yearTo}
              onChange={(e) => onUpdate({ yearTo: e.target.value })}
              placeholder="2026"
              className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Venues</h3>
        <div className="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm">
          {(data?.facets.venues ?? []).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => onUpdate({ venue: venueFilter === v.slug ? '' : v.slug })}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left ${
                venueFilter === v.slug
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="truncate">{v.name}</span>
              <span className="shrink-0 text-xs opacity-80">{v.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Subjects</h3>
        <div className="mt-2 max-h-56 space-y-1 overflow-y-auto text-sm">
          {(data?.facets.subjects ?? []).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onUpdate({ subject: subjectFilter === s.name ? '' : s.name })}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left ${
                subjectFilter.toLowerCase() === s.name.toLowerCase()
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="truncate">{s.name}</span>
              <span className="shrink-0 text-xs opacity-80">{s.count}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SearchContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const q = searchParams.get('q') ?? '';
  const yearFrom = searchParams.get('yearFrom') ?? '';
  const yearTo = searchParams.get('yearTo') ?? '';
  const typeFilter = searchParams.get('type') ?? '';
  const venueFilter = searchParams.get('venue') ?? '';
  const subjectFilter = searchParams.get('subject') ?? '';
  const openAccessFilter = searchParams.get('openAccess') ?? '';
  const sort = searchParams.get('sort') ?? 'relevance';
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1);

  const [queryDraft, setQueryDraft] = useState<{ base: string; value: string }>({
    base: q,
    value: q,
  });
  const queryInput = queryDraft.base === q ? queryDraft.value : q;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false);
    }
    if (drawerOpen) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    return undefined;
  }, [drawerOpen]);

  const queryString = searchParams.toString();

  const saveSearchMutation = useMutation({
    mutationFn: () =>
      apiFetch('/me/searches', {
        method: 'POST',
        body: JSON.stringify({
          name: q ? `Search: ${q}` : 'Filtered search',
          query: {
            ...(q ? { q } : {}),
            ...(yearFrom ? { yearFrom: Number(yearFrom) } : {}),
            ...(yearTo ? { yearTo: Number(yearTo) } : {}),
            ...(typeFilter ? { type: typeFilter } : {}),
            ...(venueFilter ? { venue: venueFilter } : {}),
            ...(subjectFilter ? { subject: subjectFilter } : {}),
            ...(openAccessFilter === 'true' || openAccessFilter === 'false'
              ? { openAccess: openAccessFilter === 'true' }
              : {}),
          },
        }),
      }),
    onSuccess: () => setSavedNotice('Search saved to your Library.'),
  });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['search', queryString],
    queryFn: () =>
      apiFetch<SearchResponse>(`/search${queryString ? `?${queryString}` : ''}`, {
        skipAuthRetry: true,
      }),
  });

  function updateParams(updates: Record<string, string>, resetPage = true) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v) {
        next.set(k, v);
      } else {
        next.delete(k);
      }
    }
    if (resetPage && !('page' in updates)) {
      next.delete('page');
    }
    const qs = next.toString();
    router.push(qs ? `/search?${qs}` : '/search');
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    updateParams({ q: queryInput.trim() });
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 20) return prev;
      return [...prev, id];
    });
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <form onSubmit={handleSearchSubmit} role="search" className="flex flex-col gap-3 sm:flex-row">
          <label htmlFor="search-input" className="sr-only">
            Search articles
          </label>
          <input
            id="search-input"
            type="search"
            value={queryInput}
            onChange={(e) => setQueryDraft({ base: q, value: e.target.value })}
            placeholder="Search by title, keywords, author, or abstract..."
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
          />
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Search
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-controls="mobile-filters-drawer"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              Filters
            </button>
            <p className="text-sm text-slate-600" aria-live="polite">
              {data ? `${data.total} result${data.total === 1 ? '' : 's'}` : 'Searching...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/search/advanced"
              className="text-sm font-medium text-indigo-700 hover:underline"
            >
              Advanced search
            </Link>
            {user && (
              <button
                type="button"
                disabled={saveSearchMutation.isPending}
                onClick={() => saveSearchMutation.mutate()}
                className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Save search
              </button>
            )}
            <label htmlFor="sort-select" className="text-sm text-slate-600">
              Sort
            </label>
            <select
              id="sort-select"
              value={sort}
              onChange={(e) => updateParams({ sort: e.target.value })}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="relevance">Relevance</option>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="cited">Most cited</option>
            </select>
          </div>
        </div>
        {savedNotice && (
          <p className="mt-2 text-xs text-emerald-800">{savedNotice}</p>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
          <span>{selectedIds.length} selected for citation export (max 20)</span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/v1/citations?ids=${encodeURIComponent(selectedIds.join(','))}&format=bibtex`}
              download="scholarhub-citations.bib"
              className="rounded-md bg-indigo-700 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-800"
            >
              Export BibTeX
            </a>
            <a
              href={`/api/v1/citations?ids=${encodeURIComponent(selectedIds.join(','))}&format=ris`}
              download="scholarhub-citations.ris"
              className="rounded-md bg-indigo-700 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-800"
            >
              Export RIS
            </a>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md border border-indigo-300 px-3 py-1 text-xs font-medium hover:bg-indigo-100"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {drawerOpen && (
        <div
          id="mobile-filters-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Search filters"
          className="fixed inset-0 z-50 flex bg-slate-900/40 lg:hidden"
        >
          <div className="h-full w-80 max-w-full overflow-y-auto bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="font-semibold text-slate-900">Filter results</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium"
              >
                Close
              </button>
            </div>
            <SearchFiltersPanel
              data={data}
              typeFilter={typeFilter}
              venueFilter={venueFilter}
              subjectFilter={subjectFilter}
              openAccessFilter={openAccessFilter}
              yearFrom={yearFrom}
              yearTo={yearTo}
              onUpdate={(u) => {
                updateParams(u);
                setDrawerOpen(false);
              }}
              onClear={() => {
                router.push('/search');
                setDrawerOpen(false);
              }}
            />
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="hidden rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:block">
          <SearchFiltersPanel
            data={data}
            typeFilter={typeFilter}
            venueFilter={venueFilter}
            subjectFilter={subjectFilter}
            openAccessFilter={openAccessFilter}
            yearFrom={yearFrom}
            yearTo={yearTo}
            onUpdate={(u) => updateParams(u)}
            onClear={() => router.push('/search')}
          />
        </aside>

        <div className="min-w-0 space-y-4">
          {isLoading ? (
            <div className="space-y-4" role="status" aria-label="Loading search results">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-40 animate-pulse rounded-xl bg-slate-200" />
              ))}
            </div>
          ) : isError ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
              {error instanceof Error ? error.message : 'Failed to load search results.'}
            </div>
          ) : !data || data.items.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
              <h2 className="text-lg font-semibold text-slate-900">No matching articles found</h2>
              <p className="mt-2 text-sm text-slate-600">
                Try broader keywords or clear active filters.
              </p>
              <button
                type="button"
                onClick={() => router.push('/search')}
                className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-4">
                {data.items.map((article) => (
                  <ArticleCard
                    key={article.id}
                    article={article}
                    selected={selectedIds.includes(article.id)}
                    onToggleSelect={toggleSelect}
                    selectionDisabled={selectedIds.length >= 20}
                  />
                ))}
              </div>

              <nav
                aria-label="Pagination"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"
              >
                <span className="text-slate-600">
                  Page {page} of {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => updateParams({ page: String(page - 1) }, false)}
                    className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => updateParams({ page: String(page + 1) }, false)}
                    className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </nav>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-8">
          <div className="h-24 animate-pulse rounded-xl bg-slate-200" />
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
