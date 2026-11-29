'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { ApiError, apiFetch } from '@/lib/api-client';

interface ReviewAssignment {
  id: string;
  versionId: string;
  inviteStatus: 'invited' | 'accepted' | 'declined' | 'completed';
  dueAt: string;
  score: number | null;
  comments: string | null;
  privateNote: string | null;
  recommendation: 'accept' | 'minor_revision' | 'major_revision' | 'reject' | null;
  completedAt: string | null;
  canOpenPdf: boolean;
  manuscript: {
    submissionId: string;
    versionNumber: number;
    title: string;
    abstract: string;
    keywords: string[];
    status: string;
    venue: { id: string; slug: string; name: string; type: string };
    authors: Array<{ name: string; affiliation: string | null; position: number }>;
  };
}

function ReviewsDashboardContent() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [score, setScore] = useState<number>(4);
  const [recommendation, setRecommendation] = useState<
    'accept' | 'minor_revision' | 'major_revision' | 'reject'
  >('accept');
  const [comments, setComments] = useState('');
  const [privateNote, setPrivateNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['reviews', 'mine'],
    queryFn: () => apiFetch<{ items: ReviewAssignment[] }>('/reviews'),
  });

  const respondMutation = useMutation({
    mutationFn: ({ id, inviteStatus }: { id: string; inviteStatus: 'accepted' | 'declined' }) =>
      apiFetch<ReviewAssignment>(`/reviews/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ inviteStatus }),
      }),
    onSuccess: (updated) => {
      setErrorMsg(null);
      setNotice(`Invitation ${updated.inviteStatus}.`);
      void queryClient.invalidateQueries({ queryKey: ['reviews'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to respond to invitation');
    },
  });

  const saveReviewMutation = useMutation({
    mutationFn: ({ id, submit }: { id: string; submit: boolean }) =>
      apiFetch<ReviewAssignment>(`/reviews/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          score,
          recommendation,
          comments,
          privateNote,
          submit,
        }),
      }),
    onSuccess: (updated, vars) => {
      setErrorMsg(null);
      setNotice(vars.submit ? 'Review submitted.' : 'Review draft saved.');
      setSelectedId(updated.id);
      void queryClient.invalidateQueries({ queryKey: ['reviews'] });
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to save review');
    },
  });

  const items = listQuery.data?.items ?? [];
  const active = items.find((r) => r.id === selectedId) ?? items[0] ?? null;

  function selectReview(item: ReviewAssignment) {
    setSelectedId(item.id);
    setScore(item.score ?? 4);
    setRecommendation(item.recommendation ?? 'accept');
    setComments(item.comments ?? '');
    setPrivateNote(item.privateNote ?? '');
    setNotice(null);
    setErrorMsg(null);
  }

  async function openManuscriptPdf(item: ReviewAssignment) {
    try {
      const res = await apiFetch<{ url: string }>(
        `/submissions/${item.manuscript.submissionId}/versions/${item.manuscript.versionNumber}/pdf`,
      );
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to open manuscript PDF');
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    saveReviewMutation.mutate({ id: active.id, submit: true });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Peer Reviews</h1>
        <p className="mt-1 text-sm text-slate-600">
          Review invitations, deadlines, manuscript PDFs, and recommendations.
        </p>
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

      {listQuery.isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No peer review invitations assigned yet.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Assignments ({items.length})
            </h2>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectReview(item)}
                className={`w-full rounded-lg border p-3 text-left text-sm ${
                  active?.id === item.id
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <p className="font-semibold text-slate-900">{item.manuscript.title}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {item.manuscript.venue.name} · v{item.manuscript.versionNumber}
                </p>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 font-medium text-slate-800">
                    {item.inviteStatus}
                  </span>
                  <span className="text-slate-500">
                    Due {new Date(item.dueAt).toLocaleDateString()}
                  </span>
                </div>
              </button>
            ))}
          </aside>

          {active && (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-indigo-700">
                  {active.manuscript.venue.name} · Version {active.manuscript.versionNumber}
                </p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">
                  {active.manuscript.title}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Authors: {active.manuscript.authors.map((a) => a.name).join(', ')}
                </p>
                <p className="mt-3 text-sm leading-relaxed text-slate-700">
                  {active.manuscript.abstract}
                </p>
              </div>

              {active.inviteStatus === 'invited' && (
                <div className="flex flex-wrap gap-3 rounded-lg border border-indigo-200 bg-indigo-50 p-4">
                  <p className="w-full text-sm text-indigo-950">
                    Accept this invitation to unlock the manuscript PDF and review form.
                  </p>
                  <button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() =>
                      respondMutation.mutate({ id: active.id, inviteStatus: 'accepted' })
                    }
                    className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    Accept invitation
                  </button>
                  <button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() =>
                      respondMutation.mutate({ id: active.id, inviteStatus: 'declined' })
                    }
                    className="rounded-md border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Decline
                  </button>
                </div>
              )}

              {active.canOpenPdf && (
                <div>
                  <button
                    type="button"
                    onClick={() => openManuscriptPdf(active)}
                    className="rounded-md border border-slate-300 px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Open manuscript PDF
                  </button>
                </div>
              )}

              {active.inviteStatus === 'accepted' && (
                <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-200 pt-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="rev-score" className="block text-sm font-medium text-slate-700">
                        Score (1 to 5)
                      </label>
                      <select
                        id="rev-score"
                        value={score}
                        onChange={(e) => setScore(Number(e.target.value))}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="rev-rec" className="block text-sm font-medium text-slate-700">
                        Recommendation
                      </label>
                      <select
                        id="rev-rec"
                        value={recommendation}
                        onChange={(e) =>
                          setRecommendation(
                            e.target.value as
                              | 'accept'
                              | 'minor_revision'
                              | 'major_revision'
                              | 'reject',
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="accept">Accept</option>
                        <option value="minor_revision">Minor revision</option>
                        <option value="major_revision">Major revision</option>
                        <option value="reject">Reject</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="rev-comments" className="block text-sm font-medium text-slate-700">
                      Comments for authors
                    </label>
                    <textarea
                      id="rev-comments"
                      required
                      rows={4}
                      value={comments}
                      onChange={(e) => setComments(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="rev-private" className="block text-sm font-medium text-slate-700">
                      Confidential note to editor (never shown to authors)
                    </label>
                    <textarea
                      id="rev-private"
                      rows={2}
                      value={privateNote}
                      onChange={(e) => setPrivateNote(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={saveReviewMutation.isPending}
                      onClick={() => saveReviewMutation.mutate({ id: active.id, submit: false })}
                      className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Save draft
                    </button>
                    <button
                      type="submit"
                      disabled={saveReviewMutation.isPending}
                      className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Submit review
                    </button>
                  </div>
                </form>
              )}

              {active.inviteStatus === 'completed' && (
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
                  <p className="font-semibold">
                    Review completed ({active.recommendation}, score {active.score}/5)
                  </p>
                  <p>{active.comments}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ReviewsDashboardPage() {
  return (
    <ProtectedRoute roles={['REVIEWER', 'ADMIN']}>
      <ReviewsDashboardContent />
    </ProtectedRoute>
  );
}
