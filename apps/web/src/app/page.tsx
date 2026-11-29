import Link from 'next/link';
import { Suspense } from 'react';
import { ArticleCard } from '@/components/article-card';
import { fetchPublicApi } from '@/lib/server-api';
import type { HomeResponse } from '@/lib/types';

function HomeSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10" aria-busy="true">
      <div className="h-32 animate-pulse rounded-2xl bg-slate-200" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((n) => (
          <div key={n} className="h-36 animate-pulse rounded-xl bg-slate-200" />
        ))}
      </div>
    </div>
  );
}

async function HomeContent() {
  const data = await fetchPublicApi<HomeResponse>('/home');

  if (!data) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900"
        >
          Unable to load the ScholarHub catalogue right now. Please try again shortly.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-12 px-4 py-8 sm:py-10">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-10">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Discover peer-reviewed research across journals and conferences
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 sm:text-base">
          Search 500+ papers by title, keywords, authors, or abstract, filter by venue and access,
          and export citations.
        </p>

        <form action="/search" method="GET" role="search" className="mt-6 flex flex-col gap-3 sm:flex-row">
          <label htmlFor="home-search-q" className="sr-only">
            Search articles
          </label>
          <input
            id="home-search-q"
            name="q"
            type="search"
            placeholder="Search titles, authors, keywords, or topics..."
            className="w-full rounded-lg border border-slate-300 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
          />
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Search papers
          </button>
        </form>
      </section>

      <section aria-labelledby="subjects-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="subjects-heading" className="text-xl font-bold text-slate-900">
            Browse by subject
          </h2>
          <Link href="/search" className="text-sm font-medium text-indigo-700 hover:underline">
            Explore all papers
          </Link>
        </div>

        {data.subjects.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">No subjects available yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.subjects.map((subject) => (
              <div
                key={subject.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <Link
                  href={`/search?subject=${encodeURIComponent(subject.name)}`}
                  className="text-base font-semibold text-slate-900 hover:text-indigo-700 hover:underline"
                >
                  {subject.name}
                </Link>
                {subject.children && subject.children.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {subject.children.map((child) => (
                      <li key={child.id}>
                        <Link
                          href={`/search?subject=${encodeURIComponent(child.name)}`}
                          className="inline-block rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
                        >
                          {child.name} ({child.articleCount ?? 0})
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="recent-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="recent-heading" className="text-xl font-bold text-slate-900">
            Recent articles
          </h2>
          <Link
            href="/search?sort=newest"
            className="text-sm font-medium text-indigo-700 hover:underline"
          >
            View newest
          </Link>
        </div>

        {data.recentArticles.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">No published articles yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {data.recentArticles.map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="downloaded-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="downloaded-heading" className="text-xl font-bold text-slate-900">
            Most downloaded
          </h2>
          <Link
            href="/search?sort=cited"
            className="text-sm font-medium text-indigo-700 hover:underline"
          >
            Most cited
          </Link>
        </div>

        {data.mostDownloadedArticles.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">No downloads recorded yet.</p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {data.mostDownloadedArticles.map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}
