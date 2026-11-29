'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { ProtectedRoute } from '@/components/auth/protected-route';
import { ApiError, apiFetch } from '@/lib/api-client';

interface EditorReview {
  id: string;
  inviteStatus: 'invited' | 'accepted' | 'declined' | 'completed';
  dueAt: string;
  score: number | null;
  comments: string | null;
  privateNote: string | null;
  recommendation: string | null;
  completedAt: string | null;
  reviewer: { id: string; name: string; email: string; affiliation: string | null };
}

interface EditorSubmission {
  id: string;
  venueId: string;
  title: string;
  abstract: string;
  keywords: string[];
  status: string;
  submittedAt: string | null;
  submitter: { id: string; name: string; email: string };
  venue: { id: string; slug: string; name: string; type: string };
  authors: Array<{ id: string; name: string; affiliation: string | null; position: number }>;
  subjects: Array<{ id: string; name: string }>;
  versions: Array<{
    id: string;
    number: number;
    responseNote: string | null;
    submittedAt: string | null;
    file: { id: string; originalName: string; size: number };
    reviews: EditorReview[];
  }>;
  article: { id: string; doiSample: string } | null;
}

interface EditorVenue {
  id: string;
  slug: string;
  name: string;
  type: string;
  issues: Array<{
    id: string;
    year: number;
    volume: number;
    number: number;
    publishedAt: string | null;
  }>;
}

function EditorDashboardContent() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [screenNote, setScreenNote] = useState('');
  const [reviewerEmail, setReviewerEmail] = useState('reviewer@scholarhub.test');
  const [dueAt, setDueAt] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [decisionNote, setDecisionNote] = useState('');
  const [issueYear, setIssueYear] = useState(2026);
  const [issueVolume, setIssueVolume] = useState(99);
  const [issueNumber, setIssueNumber] = useState(1);
  const [publishIssueId, setPublishIssueId] = useState('');
  const [publishOpenAccess, setPublishOpenAccess] = useState(true);

  const queueQuery = useQuery({
    queryKey: ['editor', 'submissions'],
    queryFn: () => apiFetch<{ items: EditorSubmission[] }>('/editor/submissions'),
  });

  const venuesQuery = useQuery({
    queryKey: ['editor', 'venues'],
    queryFn: () => apiFetch<EditorVenue[]>('/editor/venues'),
  });

  const allItems = queueQuery.data?.items ?? [];
  const filteredItems = statusFilter
    ? allItems.filter((item) => item.status === statusFilter)
    : allItems;
  const active = filteredItems.find((s) => s.id === selectedId) ?? filteredItems[0] ?? null;
  const activeVenue = (venuesQuery.data ?? []).find((v) => v.id === active?.venueId);
  const effectiveIssueId = publishIssueId || activeVenue?.issues[0]?.id || '';

  const refreshEditor = () => {
    void queryClient.invalidateQueries({ queryKey: ['editor'] });
  };

  const screenMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'start_review' | 'reject' }) =>
      apiFetch(`/submissions/${id}/screen`, {
        method: 'POST',
        body: JSON.stringify({ action, note: screenNote.trim() || undefined }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Screening action saved.');
      setScreenNote('');
      refreshEditor();
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Screening failed');
    },
  });

  const inviteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/submissions/${id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({
          reviewerEmail,
          dueAt: new Date(`${dueAt}T23:59:59Z`).toISOString(),
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Reviewer invited.');
      refreshEditor();
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Invitation failed');
    },
  });

  const resumeMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/submissions/${id}/resume`, {
        method: 'POST',
        body: JSON.stringify({ note: decisionNote.trim() || undefined }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Review resumed.');
      setDecisionNote('');
      refreshEditor();
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to resume review');
    },
  });

  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'accept' | 'revise' | 'reject' }) =>
      apiFetch(`/submissions/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: decisionNote.trim() || undefined }),
      }),
    onSuccess: (_data, vars) => {
      setErrorMsg(null);
      setNotice(`Decision recorded: ${vars.decision}.`);
      setDecisionNote('');
      refreshEditor();
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Decision failed');
    },
  });

  const createIssueMutation = useMutation({
    mutationFn: (venueId: string) =>
      apiFetch<{ id: string }>('/issues', {
        method: 'POST',
        body: JSON.stringify({
          venueId,
          year: Number(issueYear),
          volume: Number(issueVolume),
          number: Number(issueNumber),
        }),
      }),
    onSuccess: (issue) => {
      setPublishIssueId(issue.id);
      setErrorMsg(null);
      setNotice('Issue created.');
      refreshEditor();
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create issue');
    },
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ id: string; doiSample: string }>(`/submissions/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({
          issueId: effectiveIssueId,
          openAccess: publishOpenAccess,
        }),
      }),
    onSuccess: (article) => {
      setErrorMsg(null);
      setNotice(`Published article (${article.doiSample}).`);
      refreshEditor();
    },
    onError: (err) => {
      setNotice(null);
      setErrorMsg(err instanceof ApiError ? err.message : 'Publishing failed');
    },
  });

  async function openVersionPdf(submissionId: string, versionNumber: number) {
    try {
      const res = await apiFetch<{ url: string }>(
        `/submissions/${submissionId}/versions/${versionNumber}/pdf`,
      );
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to open PDF');
    }
  }

  function handleInviteSubmit(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    inviteMutation.mutate(active.id);
  }

  function handleCreateIssueSubmit(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    createIssueMutation.mutate(active.venueId);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Editorial Queue</h1>
          <p className="mt-1 text-sm text-slate-600">
            Screen manuscripts, invite reviewers, record decisions, build issues, and publish.
          </p>
        </div>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          <option value="">All statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under review</option>
          <option value="revision_requested">Revision requested</option>
          <option value="accepted">Accepted</option>
          <option value="published">Published</option>
          <option value="rejected">Rejected</option>
        </select>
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

      {queueQuery.isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
      ) : filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No submissions in your assigned venues.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Queue ({filteredItems.length})
            </h2>
            {filteredItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  setPublishIssueId('');
                  setNotice(null);
                  setErrorMsg(null);
                }}
                className={`w-full rounded-lg border p-3 text-left text-sm ${
                  active?.id === item.id
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <p className="font-semibold text-slate-900">{item.title}</p>
                <p className="mt-1 text-xs text-slate-600">{item.venue.name}</p>
                <span className="mt-2 inline-block rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800">
                  {item.status}
                </span>
              </button>
            ))}
          </aside>

          {active && (
            <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium uppercase tracking-wide text-indigo-700">
                    {active.venue.name}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
                    {active.status}
                  </span>
                </div>
                <h2 className="mt-1 text-xl font-bold text-slate-900">{active.title}</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Submitter: {active.submitter.name} ({active.submitter.email}) · Authors:{' '}
                  {active.authors.map((a) => a.name).join(', ')}
                </p>
                <p className="mt-3 text-sm text-slate-700">{active.abstract}</p>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900">Versions & Reviews</h3>
                <div className="mt-2 space-y-3">
                  {active.versions.map((ver) => (
                    <div key={ver.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          Version {ver.number} · {ver.file.originalName}
                        </span>
                        <button
                          type="button"
                          onClick={() => openVersionPdf(active.id, ver.number)}
                          className="rounded border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50"
                        >
                          Open PDF
                        </button>
                      </div>
                      {ver.responseNote && (
                        <p className="mt-1 text-slate-600">Author note: {ver.responseNote}</p>
                      )}
                      {ver.reviews.length > 0 && (
                        <ul className="mt-2 space-y-2 border-t border-slate-100 pt-2">
                          {ver.reviews.map((rev) => (
                            <li key={rev.id} className="rounded bg-slate-50 p-2">
                              <p className="font-medium text-slate-800">
                                {rev.reviewer.name} ({rev.reviewer.email}) — {rev.inviteStatus}
                                {rev.recommendation ? ` · ${rev.recommendation} (${rev.score}/5)` : ''}
                              </p>
                              {rev.comments && <p className="mt-1 text-slate-700">{rev.comments}</p>}
                              {rev.privateNote && (
                                <p className="mt-1 text-amber-900">
                                  Confidential note: {rev.privateNote}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {active.status === 'submitted' && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <h3 className="text-sm font-semibold text-slate-900">Initial Screening</h3>
                  <textarea
                    rows={2}
                    value={screenNote}
                    onChange={(e) => setScreenNote(e.target.value)}
                    placeholder="Screening note (optional)"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={screenMutation.isPending}
                      onClick={() => screenMutation.mutate({ id: active.id, action: 'start_review' })}
                      className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Send to peer review
                    </button>
                    <button
                      type="button"
                      disabled={screenMutation.isPending}
                      onClick={() => screenMutation.mutate({ id: active.id, action: 'reject' })}
                      className="rounded-md border border-red-300 px-4 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
                    >
                      Desk reject
                    </button>
                  </div>
                </div>
              )}

              {active.status === 'under_review' && (
                <div className="space-y-5 border-t border-slate-200 pt-4">
                  <form onSubmit={handleInviteSubmit} className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">Invite Reviewer</h3>
                    <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
                      <input
                        type="email"
                        required
                        value={reviewerEmail}
                        onChange={(e) => setReviewerEmail(e.target.value)}
                        placeholder="reviewer@scholarhub.test"
                        aria-label="Reviewer email"
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="date"
                        required
                        value={dueAt}
                        onChange={(e) => setDueAt(e.target.value)}
                        aria-label="Due date"
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={inviteMutation.isPending}
                        className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                      >
                        Invite reviewer
                      </button>
                    </div>
                  </form>

                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <h3 className="text-sm font-semibold text-slate-900">Editorial Decision</h3>
                    <textarea
                      rows={2}
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="Decision rationale (optional)"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={decisionMutation.isPending}
                        onClick={() => decisionMutation.mutate({ id: active.id, decision: 'accept' })}
                        className="rounded-md bg-emerald-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        disabled={decisionMutation.isPending}
                        onClick={() => decisionMutation.mutate({ id: active.id, decision: 'revise' })}
                        className="rounded-md border border-amber-400 bg-amber-50 px-4 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
                      >
                        Request revision
                      </button>
                      <button
                        type="button"
                        disabled={decisionMutation.isPending}
                        onClick={() => decisionMutation.mutate({ id: active.id, decision: 'reject' })}
                        className="rounded-md border border-red-300 px-4 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {active.status === 'revision_requested' && (
                <div className="space-y-3 border-t border-slate-200 pt-4">
                  <h3 className="text-sm font-semibold text-slate-900">Resume Review After Revision</h3>
                  <textarea
                    rows={2}
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Note for resuming review (optional)"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={resumeMutation.isPending}
                    onClick={() => resumeMutation.mutate(active.id)}
                    className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    Resume review
                  </button>
                </div>
              )}

              {active.status === 'accepted' && (
                <div className="space-y-5 border-t border-slate-200 pt-4">
                  <form onSubmit={handleCreateIssueSubmit} className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">Issue Builder</h3>
                    <div className="grid gap-3 sm:grid-cols-4">
                      <div>
                        <label htmlFor="issue-year" className="block text-xs text-slate-600">
                          Year
                        </label>
                        <input
                          id="issue-year"
                          type="number"
                          value={issueYear}
                          onChange={(e) => setIssueYear(Number(e.target.value))}
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="issue-vol" className="block text-xs text-slate-600">
                          Volume
                        </label>
                        <input
                          id="issue-vol"
                          type="number"
                          value={issueVolume}
                          onChange={(e) => setIssueVolume(Number(e.target.value))}
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="issue-num" className="block text-xs text-slate-600">
                          Number
                        </label>
                        <input
                          id="issue-num"
                          type="number"
                          value={issueNumber}
                          onChange={(e) => setIssueNumber(Number(e.target.value))}
                          className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          disabled={createIssueMutation.isPending}
                          className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                        >
                          Create issue
                        </button>
                      </div>
                    </div>
                  </form>

                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <h3 className="text-sm font-semibold text-slate-900">Publish Article</h3>
                    <div className="flex flex-wrap items-center gap-4">
                      <select
                        aria-label="Target issue"
                        value={effectiveIssueId}
                        onChange={(e) => setPublishIssueId(e.target.value)}
                        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        {(activeVenue?.issues ?? []).map((iss) => (
                          <option key={iss.id} value={iss.id}>
                            Vol. {iss.volume}, No. {iss.number} ({iss.year})
                          </option>
                        ))}
                      </select>

                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          checked={publishOpenAccess}
                          onChange={(e) => setPublishOpenAccess(e.target.checked)}
                        />
                        <span>Open Access</span>
                      </label>

                      <button
                        type="button"
                        disabled={!effectiveIssueId || publishMutation.isPending}
                        onClick={() => publishMutation.mutate(active.id)}
                        className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Publish article
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {active.status === 'published' && active.article && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
                  Published with Sample DOI <strong>{active.article.doiSample}</strong>.{' '}
                  <Link
                    href={`/articles/${active.article.id}`}
                    className="font-semibold underline"
                  >
                    Open published article
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function EditorDashboardPage() {
  return (
    <ProtectedRoute roles={['EDITOR', 'ADMIN']}>
      <EditorDashboardContent />
    </ProtectedRoute>
  );
}
