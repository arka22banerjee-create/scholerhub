'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { useAuth } from '@/components/auth/auth-provider';
import { ApiError, apiFetch } from '@/lib/api-client';
import type { SubjectSummary, VenueListItem } from '@/lib/types';

interface SubmissionListItem {
  id: string;
  venueId: string;
  title: string;
  status: string;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  venue: { id: string; slug: string; name: string; type: string };
  _count: { versions: number; authors: number };
}

interface SubmissionDetail {
  id: string;
  venueId: string;
  title: string;
  abstract: string;
  keywords: string[];
  status: string;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  venue: { id: string; slug: string; name: string; type: string };
  authors: Array<{
    id: string;
    userId: string | null;
    name: string;
    affiliation: string | null;
    position: number;
  }>;
  subjects: Array<{ id: string; name: string; parentId: string | null }>;
  versions: Array<{
    id: string;
    number: number;
    responseNote: string | null;
    submittedAt: string | null;
    createdAt: string;
    file: { id: string; originalName: string; size: number; mimeType: string };
    reviews: Array<{
      id: string;
      score: number | null;
      comments: string | null;
      recommendation: string | null;
      completedAt: string | null;
    }>;
  }>;
  timeline: Array<{
    id: string;
    action: string;
    details: { from?: string | null; to?: string; note?: string | null } | null;
    createdAt: string;
  }>;
}

interface AuthorRow {
  name: string;
  affiliation: string;
  userId?: string;
}

const STEP_LABELS = [
  '1. Venue & Metadata',
  '2. Authors',
  '3. PDF Upload',
  '4. Review & Submit',
] as const;

function SubmissionsDashboardContent() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [step, setStep] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 1 state
  const [venueId, setVenueId] = useState('');
  const [title, setTitle] = useState('');
  const [abstract, setAbstract] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [subjectIds, setSubjectIds] = useState<string[]>([]);

  // Step 2 state
  const [authors, setAuthors] = useState<AuthorRow[]>([
    { name: user?.name ?? '', affiliation: user?.affiliation ?? '', userId: user?.id },
  ]);

  // Step 3 state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [responseNote, setResponseNote] = useState('');

  // Step 4 state
  const [submitNote, setSubmitNote] = useState('');

  const listQuery = useQuery({
    queryKey: ['submissions', 'mine'],
    queryFn: () => apiFetch<{ items: SubmissionListItem[] }>('/submissions'),
  });

  const venuesQuery = useQuery({
    queryKey: ['public', 'venues'],
    queryFn: () => apiFetch<VenueListItem[]>('/venues', { skipAuthRetry: true }),
  });

  const subjectsQuery = useQuery({
    queryKey: ['public', 'subjects'],
    queryFn: () => apiFetch<SubjectSummary[]>('/subjects', { skipAuthRetry: true }),
  });

  const detailQuery = useQuery({
    queryKey: ['submissions', 'detail', selectedId],
    queryFn: () => apiFetch<SubmissionDetail>(`/submissions/${selectedId}`),
    enabled: Boolean(selectedId) && !creatingNew,
  });

  const allSubjects = (subjectsQuery.data ?? []).flatMap((parent) => [
    parent,
    ...(parent.children ?? []),
  ]);

  function loadSubmissionIntoWizard(detail: SubmissionDetail) {
    setVenueId(detail.venueId);
    setTitle(detail.title);
    setAbstract(detail.abstract);
    setKeywordsText(detail.keywords.join(', '));
    setSubjectIds(detail.subjects.map((s) => s.id));
    setAuthors(
      detail.authors.map((a) => ({
        name: a.name,
        affiliation: a.affiliation ?? '',
        userId: a.userId ?? undefined,
      })),
    );
    setPdfFile(null);
    setResponseNote('');
    setSubmitNote('');
  }

  function startNewDraft() {
    setCreatingNew(true);
    setSelectedId(null);
    setStep(0);
    setNotice(null);
    setErrorMsg(null);
    setVenueId(venuesQuery.data?.[0]?.id ?? '');
    setTitle('');
    setAbstract('');
    setKeywordsText('');
    setSubjectIds([]);
    setAuthors([
      {
        name: user?.name ?? '',
        affiliation: user?.affiliation ?? '',
        userId: user?.id,
      },
    ]);
    setPdfFile(null);
    setResponseNote('');
    setSubmitNote('');
  }

  const saveStep1Mutation = useMutation({
    mutationFn: async () => {
      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter((k) => k.length > 0);
      const payload = {
        venueId: venueId || venuesQuery.data?.[0]?.id,
        title,
        abstract,
        keywords,
        subjectIds,
      };
      if (creatingNew || !selectedId) {
        return apiFetch<SubmissionDetail>('/submissions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<SubmissionDetail>(`/submissions/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (saved) => {
      setCreatingNew(false);
      setSelectedId(saved.id);
      setErrorMsg(null);
      setNotice('Draft metadata saved.');
      setStep(1);
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to save draft metadata');
    },
  });

  const saveAuthorsMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('Save step 1 first');
      return apiFetch<SubmissionDetail>(`/submissions/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          authors: authors
            .filter((a) => a.name.trim().length > 0)
            .map((a) => ({
              name: a.name.trim(),
              affiliation: a.affiliation.trim() || undefined,
              userId: a.userId,
            })),
        }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Authors saved to draft.');
      setStep(2);
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to save authors');
    },
  });

  const uploadPdfMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('Save step 1 first');
      if (!pdfFile) throw new Error('Select a PDF file first');
      const form = new FormData();
      form.append('file', pdfFile);
      if (responseNote.trim()) {
        form.append('responseNote', responseNote.trim());
      }
      return apiFetch<SubmissionDetail>(`/submissions/${selectedId}/files`, {
        method: 'POST',
        body: form,
      });
    },
    onSuccess: () => {
      setPdfFile(null);
      setErrorMsg(null);
      setNotice('PDF uploaded to draft.');
      setStep(3);
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(
        err instanceof ApiError || err instanceof Error ? err.message : 'Upload failed',
      );
    },
  });

  const actionMutation = useMutation({
    mutationFn: async (action: 'submit' | 'resubmit' | 'withdraw') => {
      if (!selectedId) throw new Error('No submission selected');
      return apiFetch<SubmissionDetail>(`/submissions/${selectedId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ note: submitNote.trim() || undefined }),
      });
    },
    onSuccess: (updated, action) => {
      setErrorMsg(null);
      setNotice(`Submission ${action} succeeded (status: ${updated.status}).`);
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Action failed');
    },
  });

  async function openVersionPdf(versionNumber: number) {
    if (!selectedId) return;
    try {
      const res = await apiFetch<{ url: string }>(
        `/submissions/${selectedId}/versions/${versionNumber}/pdf`,
      );
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to open PDF');
    }
  }

  const activeDetail = creatingNew ? null : detailQuery.data;
  const isEditable =
    creatingNew ||
    activeDetail?.status === 'draft' ||
    activeDetail?.status === 'revision_requested';
  const canWithdraw =
    activeDetail &&
    ['draft', 'submitted', 'under_review', 'revision_requested', 'accepted'].includes(
      activeDetail.status,
    );

  function handleStep1Submit(e: FormEvent) {
    e.preventDefault();
    saveStep1Mutation.mutate();
  }

  function handleStep2Submit(e: FormEvent) {
    e.preventDefault();
    saveAuthorsMutation.mutate();
  }

  function handleStep3Submit(e: FormEvent) {
    e.preventDefault();
    if (!pdfFile && (activeDetail?.versions.length ?? 0) > 0) {
      setStep(3);
      return;
    }
    uploadPdfMutation.mutate();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">My Submissions</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create draft manuscripts, upload PDF versions, and track editorial status.
          </p>
        </div>
        <button
          type="button"
          onClick={startNewDraft}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          New submission
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <aside className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
            Manuscripts
          </h2>
          {listQuery.isLoading ? (
            <div className="h-28 animate-pulse rounded bg-slate-100" />
          ) : !listQuery.data || listQuery.data.items.length === 0 ? (
            <p className="text-sm text-slate-600">No submissions yet.</p>
          ) : (
            <ul className="space-y-2">
              {listQuery.data.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={async () => {
                      setCreatingNew(false);
                      setSelectedId(item.id);
                      setStep(0);
                      setNotice(null);
                      setErrorMsg(null);
                      const detail = await apiFetch<SubmissionDetail>(`/submissions/${item.id}`);
                      loadSubmissionIntoWizard(detail);
                    }}
                    className={`w-full rounded-lg border p-3 text-left text-sm transition ${
                      selectedId === item.id && !creatingNew
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-1 text-xs text-slate-600">
                      {item.venue.name} · v{item._count.versions}
                    </p>
                    <span className="mt-2 inline-block rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800">
                      {item.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="min-w-0 space-y-6">
          {!creatingNew && !selectedId ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
              <p className="text-sm text-slate-600">
                Select an existing submission or click <strong>New submission</strong> to begin.
              </p>
            </div>
          ) : !creatingNew && detailQuery.isLoading ? (
            <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
          ) : (
            <>
              {isEditable && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
                  <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                    {STEP_LABELS.map((label, idx) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setStep(idx)}
                        disabled={idx > 0 && !selectedId}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                          step === idx
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {step === 0 && (
                    <form onSubmit={handleStep1Submit} className="space-y-4">
                      <div>
                        <label htmlFor="sub-venue" className="block text-sm font-medium text-slate-700">
                          Venue
                        </label>
                        <select
                          id="sub-venue"
                          required
                          value={venueId || venuesQuery.data?.[0]?.id || ''}
                          onChange={(e) => setVenueId(e.target.value)}
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          {(venuesQuery.data ?? []).map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} ({v.type})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="sub-title" className="block text-sm font-medium text-slate-700">
                          Manuscript title
                        </label>
                        <input
                          id="sub-title"
                          type="text"
                          required
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label htmlFor="sub-abstract" className="block text-sm font-medium text-slate-700">
                          Abstract
                        </label>
                        <textarea
                          id="sub-abstract"
                          rows={4}
                          value={abstract}
                          onChange={(e) => setAbstract(e.target.value)}
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label htmlFor="sub-keywords" className="block text-sm font-medium text-slate-700">
                          Keywords (comma-separated)
                        </label>
                        <input
                          id="sub-keywords"
                          type="text"
                          value={keywordsText}
                          onChange={(e) => setKeywordsText(e.target.value)}
                          placeholder="consensus, optimization, inference"
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <p className="text-sm font-medium text-slate-700">Subjects</p>
                        <div className="mt-2 grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto rounded-md border border-slate-200 p-2.5 sm:grid-cols-2">
                          {allSubjects.map((s) => (
                            <label key={s.id} className="flex items-center gap-2 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={subjectIds.includes(s.id)}
                                onChange={(e) =>
                                  setSubjectIds((prev) =>
                                    e.target.checked
                                      ? [...prev, s.id]
                                      : prev.filter((id) => id !== s.id),
                                  )
                                }
                              />
                              <span>{s.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={saveStep1Mutation.isPending}
                        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                      >
                        {saveStep1Mutation.isPending ? 'Saving...' : 'Save draft & continue'}
                      </button>
                    </form>
                  )}

                  {step === 1 && (
                    <form onSubmit={handleStep2Submit} className="space-y-4">
                      {authors.map((author, idx) => (
                        <div
                          key={idx}
                          className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_auto]"
                        >
                          <input
                            type="text"
                            required
                            value={author.name}
                            onChange={(e) =>
                              setAuthors((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, name: e.target.value } : row,
                                ),
                              )
                            }
                            placeholder="Author name"
                            aria-label={`Author ${idx + 1} name`}
                            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                          />
                          <input
                            type="text"
                            value={author.affiliation}
                            onChange={(e) =>
                              setAuthors((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, affiliation: e.target.value } : row,
                                ),
                              )
                            }
                            placeholder="Affiliation"
                            aria-label={`Author ${idx + 1} affiliation`}
                            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                          />
                          {authors.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setAuthors((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}

                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setAuthors((prev) => [...prev, { name: '', affiliation: '' }])
                          }
                          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                        >
                          Add author
                        </button>
                        <button
                          type="submit"
                          disabled={saveAuthorsMutation.isPending}
                          className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                        >
                          Save authors & continue
                        </button>
                      </div>
                    </form>
                  )}

                  {step === 2 && (
                    <form onSubmit={handleStep3Submit} className="space-y-4">
                      <div>
                        <label htmlFor="sub-pdf" className="block text-sm font-medium text-slate-700">
                          Manuscript PDF (max 20 MB)
                        </label>
                        <input
                          id="sub-pdf"
                          type="file"
                          accept="application/pdf,.pdf"
                          onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                          className="mt-1 block w-full text-sm text-slate-700"
                        />
                      </div>

                      {activeDetail?.status === 'revision_requested' && (
                        <div>
                          <label
                            htmlFor="sub-response-note"
                            className="block text-sm font-medium text-slate-700"
                          >
                            Response to reviewers
                          </label>
                          <textarea
                            id="sub-response-note"
                            rows={3}
                            value={responseNote}
                            onChange={(e) => setResponseNote(e.target.value)}
                            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                          />
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={uploadPdfMutation.isPending}
                        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                      >
                        {uploadPdfMutation.isPending
                          ? 'Uploading...'
                          : pdfFile
                            ? 'Upload PDF & continue'
                            : 'Continue to review'}
                      </button>
                    </form>
                  )}

                  {step === 3 && activeDetail && (
                    <div className="space-y-4 text-sm">
                      <div className="rounded-lg bg-slate-50 p-4">
                        <p className="font-semibold text-slate-900">{activeDetail.title}</p>
                        <p className="mt-1 text-slate-600">{activeDetail.venue.name}</p>
                        <p className="mt-1 text-xs text-slate-600">
                          Authors: {activeDetail.authors.map((a) => a.name).join(', ')}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Subjects: {activeDetail.subjects.map((s) => s.name).join(', ') || 'None'}
                        </p>
                        <p className="mt-1 text-xs text-slate-600">
                          Versions uploaded: {activeDetail.versions.length}
                        </p>
                      </div>

                      <div>
                        <label htmlFor="sub-note" className="block text-sm font-medium text-slate-700">
                          Cover / submission note (optional)
                        </label>
                        <textarea
                          id="sub-note"
                          rows={2}
                          value={submitNote}
                          onChange={(e) => setSubmitNote(e.target.value)}
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={actionMutation.isPending}
                        onClick={() =>
                          actionMutation.mutate(
                            activeDetail.status === 'revision_requested' ? 'resubmit' : 'submit',
                          )
                        }
                        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                      >
                        {activeDetail.status === 'revision_requested'
                          ? 'Resubmit revised version'
                          : 'Submit manuscript'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeDetail && (
                <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">{activeDetail.title}</h2>
                      <p className="text-xs text-slate-600">
                        Status: <strong>{activeDetail.status}</strong> · {activeDetail.venue.name}
                      </p>
                    </div>
                    {canWithdraw && (
                      <button
                        type="button"
                        onClick={() => actionMutation.mutate('withdraw')}
                        className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        Withdraw
                      </button>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Manuscript Versions</h3>
                    {activeDetail.versions.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-600">No PDF uploaded yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {activeDetail.versions.map((ver) => (
                          <li
                            key={ver.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs"
                          >
                            <div>
                              <span className="font-semibold">Version {ver.number}</span> ·{' '}
                              {ver.file.originalName} ({Math.round(ver.file.size / 1024)} KB)
                              {ver.submittedAt && (
                                <span className="ml-2 text-slate-500">
                                  Submitted {new Date(ver.submittedAt).toLocaleString()}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => openVersionPdf(ver.number)}
                              className="rounded border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50"
                            >
                              Open PDF
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Status Timeline</h3>
                    <ol className="mt-2 space-y-2 border-l-2 border-slate-200 pl-4 text-xs">
                      {activeDetail.timeline.map((event) => (
                        <li key={event.id}>
                          <p className="font-medium text-slate-900">
                            {event.action.replace('submission.', '')}
                            {event.details?.to ? ` → ${event.details.to}` : ''}
                          </p>
                          <p className="text-slate-500">
                            {new Date(event.createdAt).toLocaleString()}
                          </p>
                          {event.details?.note && (
                            <p className="mt-0.5 text-slate-700">{event.details.note}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SubmissionsDashboardPage() {
  return (
    <ProtectedRoute roles={['AUTHOR', 'ADMIN']}>
      <SubmissionsDashboardContent />
    </ProtectedRoute>
  );
}
