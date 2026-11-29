import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ArticleActions } from '@/components/article-actions';
import { fetchPublicApi } from '@/lib/server-api';
import type { ArticleDetail } from '@/lib/types';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const article = await fetchPublicApi<ArticleDetail>(`/articles/${id}?countView=false`);
  if (!article) {
    return { title: 'Article not found | ScholarHub' };
  }

  const pubDate = article.publishedAt.slice(0, 10).replace(/-/g, '/');
  const other: Record<string, string | string[]> = {
    citation_title: article.title,
    citation_author: article.authors.map((a) => a.name),
    citation_publication_date: pubDate,
    citation_volume: String(article.issue.volume),
    citation_issue: String(article.issue.number),
    citation_abstract: article.abstract,
  };

  if (article.issue.venue.type === 'journal') {
    other['citation_journal_title'] = article.issue.venue.name;
  } else {
    other['citation_conference_title'] = article.issue.venue.name;
  }

  return {
    title: `${article.title} | ScholarHub`,
    description: article.abstract.slice(0, 160),
    other,
  };
}

async function ArticleBody({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const article = await fetchPublicApi<ArticleDetail>(`/articles/${id}`);
  if (!article) {
    notFound();
  }

  const pubDateFormatted = new Date(article.publishedAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <Link href="/venues" className="hover:underline">
          Venues
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={`/venues/${article.issue.venue.slug}`} className="hover:underline">
          {article.issue.venue.name}
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={`/issues/${article.issue.id}`} className="hover:underline">
          Vol. {article.issue.volume}, No. {article.issue.number} ({article.issue.year})
        </Link>
      </nav>

      <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={
              article.openAccess
                ? 'rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-800 ring-1 ring-emerald-200'
                : 'rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200'
            }
          >
            {article.openAccess ? 'Open Access' : 'Restricted Access'}
          </span>
          <span className="text-slate-600">Published {pubDateFormatted}</span>
        </div>

        <h1 className="mt-3 text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">
          {article.title}
        </h1>

        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-800">
          {article.authors.map((author) => (
            <li key={author.id}>
              {author.userId ? (
                <Link
                  href={`/authors/${author.userId}`}
                  className="font-medium text-indigo-700 hover:underline"
                >
                  {author.name}
                </Link>
              ) : (
                <span className="font-medium">{author.name}</span>
              )}
              {author.affiliation && (
                <span className="text-slate-500"> ({author.affiliation})</span>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span>Sample DOI: {article.doiSample}</span>
          <span>{article.citationCount} citations</span>
          <span>{article.viewCount} views</span>
          <span>{article.downloadCount} downloads</span>
        </div>

        {article.subjects.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {article.subjects.map((subject) => (
              <Link
                key={subject.id}
                href={`/search?subject=${encodeURIComponent(subject.name)}`}
                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-800"
              >
                {subject.name}
              </Link>
            ))}
          </div>
        )}

        <section className="mt-6 border-t border-slate-100 pt-6" aria-labelledby="abstract-heading">
          <h2 id="abstract-heading" className="text-base font-semibold text-slate-900">
            Abstract
          </h2>
          <p className="mt-2 leading-relaxed text-slate-700">{article.abstract}</p>

          {article.keywords.length > 0 && (
            <p className="mt-4 text-xs text-slate-600">
              <span className="font-semibold text-slate-700">Keywords: </span>
              {article.keywords.join(', ')}
            </p>
          )}
        </section>
      </article>

      <ArticleActions
        articleId={article.id}
        initialHasAccess={article.hasAccess}
        openAccess={article.openAccess}
      />

      <section
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        aria-labelledby="references-heading"
      >
        <h2 id="references-heading" className="text-base font-semibold text-slate-900">
          References ({article.references.length})
        </h2>
        {article.references.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No references listed.</p>
        ) : (
          <ol className="mt-3 list-decimal space-y-2.5 pl-5 text-sm text-slate-700">
            {article.references.map((ref) => (
              <li key={ref.id}>
                <span>{ref.rawText}</span>
                {ref.citedArticle && (
                  <>
                    {' '}
                    <Link
                      href={`/articles/${ref.citedArticle.id}`}
                      className="font-medium text-indigo-700 hover:underline"
                    >
                      View in ScholarHub
                    </Link>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export default function ArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />
        </div>
      }
    >
      <ArticleBody params={params} />
    </Suspense>
  );
}
