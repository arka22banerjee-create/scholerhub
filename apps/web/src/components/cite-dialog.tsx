'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { buildApiUrl } from '@/lib/api-url';

type Format = 'bibtex' | 'ris' | 'text';

interface CiteDialogProps {
  articleId: string;
  open: boolean;
  onClose: () => void;
}

export function CiteDialog({ articleId, open, onClose }: CiteDialogProps) {
  const [format, setFormat] = useState<Format>('bibtex');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['citation', articleId, format],
    queryFn: async () => {
      const res = await fetch(buildApiUrl(`/articles/${articleId}/citation?format=${format}`));
      if (!res.ok) throw new Error('Failed to load citation');
      return res.text();
    },
    enabled: open,
  });

  if (!open) return null;

  async function handleCopy() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cite-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between gap-4">
          <h2 id="cite-dialog-title" className="text-lg font-bold text-slate-900">
            Cite this article
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Citation format">
          {(
            [
              { id: 'bibtex', label: 'BibTeX' },
              { id: 'ris', label: 'RIS' },
              { id: 'text', label: 'Plain text' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={format === tab.id}
              onClick={() => {
                setCopied(false);
                setFormat(tab.id);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                format === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-4">
          {isLoading ? (
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
          ) : isError ? (
            <p role="alert" className="text-sm text-red-700">
              Unable to load citation.
            </p>
          ) : (
            <pre className="max-h-64 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
              {data}
            </pre>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <a
            href={buildApiUrl(`/articles/${articleId}/citation?format=${format}&download=1`)}
            className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Download file
          </a>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!data}
            className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {copied ? 'Copied!' : 'Copy citation'}
          </button>
        </div>
      </div>
    </div>
  );
}
