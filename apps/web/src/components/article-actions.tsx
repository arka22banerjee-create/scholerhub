'use client';

import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useState } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { CiteDialog } from '@/components/cite-dialog';
import { apiFetch } from '@/lib/api-client';
import type { ArticleDetail } from '@/lib/types';

const DynamicPdfViewer = dynamic(
  () => import('./pdf-viewer').then((mod) => mod.PdfViewer),
  {
    ssr: false,
    loading: () => <div className="h-96 animate-pulse rounded-lg bg-slate-200" />,
  },
);

interface ArticleActionsProps {
  articleId: string;
  initialHasAccess: boolean;
  openAccess: boolean;
}

interface PdfUrlResponse {
  url: string;
  expiresAt: string;
}

export function ArticleActions({
  articleId,
  initialHasAccess,
  openAccess,
}: ArticleActionsProps) {
  const { user, isLoading: authLoading } = useAuth();
  const [citeOpen, setCiteOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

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

  const {
    data: inlinePdf,
    isLoading: pdfLoading,
    isError: pdfError,
  } = useQuery({
    queryKey: ['article-inline-pdf', articleId, user?.id ?? 'guest'],
    queryFn: () => apiFetch<PdfUrlResponse>(`/articles/${articleId}/pdf?disposition=inline`),
    enabled: hasAccess && viewerOpen,
    staleTime: 30_000,
  });

  async function handleDownload() {
    setDownloadError(null);
    try {
      const res = await apiFetch<PdfUrlResponse>(`/articles/${articleId}/pdf`);
      const anchor = document.createElement('a');
      anchor.href = res.url;
      anchor.download = '';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Unable to download PDF');
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Full-Text PDF & Citations</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCiteOpen(true)}
            className="rounded-md border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Cite
          </button>

          {hasAccess && (
            <>
              <button
                type="button"
                onClick={() => setViewerOpen((v) => !v)}
                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                {viewerOpen ? 'Hide PDF viewer' : 'View PDF'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="rounded-md bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                Download PDF
              </button>
            </>
          )}
        </div>
      </div>

      {downloadError && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {downloadError}
        </div>
      )}

      {!hasAccess && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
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

      {hasAccess && viewerOpen && (
        <div>
          {pdfLoading ? (
            <div className="h-96 animate-pulse rounded-lg bg-slate-200" />
          ) : pdfError || !inlinePdf ? (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              Unable to load PDF preview.
            </div>
          ) : (
            <DynamicPdfViewer fileUrl={inlinePdf.url} />
          )}
        </div>
      )}

      <CiteDialog articleId={articleId} open={citeOpen} onClose={() => setCiteOpen(false)} />
    </div>
  );
}
