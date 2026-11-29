import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { fetchPublicApi } from '@/lib/server-api';
import type { VenueDetail } from '@/lib/types';

async function VenueDetailContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const venue = await fetchPublicApi<VenueDetail>(`/venues/${encodeURIComponent(slug)}`);
  if (!venue) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-600">
        <Link href="/venues" className="hover:underline">
          Venues
        </Link>{' '}
        / <span>{venue.name}</span>
      </nav>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
          {venue.type}
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">{venue.name}</h1>
        <p className="mt-2 text-sm text-slate-600">{venue.description}</p>
        <Link
          href={`/search?venue=${encodeURIComponent(venue.slug)}`}
          className="mt-4 inline-block text-sm font-medium text-indigo-700 hover:underline"
        >
          Search all articles in this venue
        </Link>
      </div>

      <section aria-labelledby="issues-heading">
        <h2 id="issues-heading" className="text-xl font-bold text-slate-900">
          Issues
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {venue.issues.map((issue) => (
            <Link
              key={issue.id}
              href={`/issues/${issue.id}`}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300"
            >
              <p className="font-semibold text-slate-900">
                Volume {issue.volume}, Number {issue.number}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Year {issue.year} · {issue.articleCount} articles
              </p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function VenueDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-slate-200" />}>
        <VenueDetailContent params={params} />
      </Suspense>
    </div>
  );
}
