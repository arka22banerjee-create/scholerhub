import Link from 'next/link';
import { Suspense } from 'react';
import { fetchPublicApi } from '@/lib/server-api';
import type { VenueListItem } from '@/lib/types';

async function VenuesContent() {
  const venues = await fetchPublicApi<VenueListItem[]>('/venues');

  if (!venues) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        Unable to load venues right now.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Journals & Conferences</h1>
        <p className="mt-1 text-sm text-slate-600">
          Browse publication venues and archive issues.
        </p>
      </div>

      {venues.length === 0 ? (
        <p className="text-sm text-slate-600">No venues available.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {venues.map((venue) => (
            <Link
              key={venue.id}
              href={`/venues/${venue.slug}`}
              className="block rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-slate-300"
            >
              <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                {venue.type}
              </span>
              <h2 className="mt-2 text-lg font-semibold text-slate-900">{venue.name}</h2>
              <p className="mt-1 text-sm text-slate-600">{venue.description}</p>
              <p className="mt-3 text-xs text-slate-500">
                {venue.issueCount} issues · {venue.articleCount} articles
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function VenuesPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-slate-200" />}>
        <VenuesContent />
      </Suspense>
    </div>
  );
}
