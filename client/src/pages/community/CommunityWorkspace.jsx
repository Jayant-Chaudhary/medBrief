import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { request } from '../../services/apiClient';
import { createCommunityApi } from './communityApi.js';
import { loadCaseThread, loadCommunityWorkspace, mergeMessages } from './communityData.js';
import { createDraftAutosave, defaultDraftStorage, loadDraft } from './draftAutosave.js';

const button = 'rounded-lg border border-line bg-surface hover:bg-subcanvas px-3 py-2 text-sm text-ink disabled:opacity-50 transition';
const card = 'rounded-xl bg-surface border border-line p-3';
const errorText = 'The request could not be completed. Check your access or try again.';

function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-xl bg-canvas ${className}`} />;
}

function WorkspaceSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-live="polite" aria-label="Loading community workspace">
      <div className="grid gap-5 md:grid-cols-3">
        <div className="space-y-3">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
        <div className="space-y-3 md:col-span-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </div>
  );
}

function ThreadSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-live="polite" aria-label="Loading conversation">
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}

export default function CommunityWorkspace() {
  const api = useMemo(() => createCommunityApi(), []);
  // Unsent care-message drafts live only in this browser (see draftAutosave.js).
  const draftStorage = useMemo(() => defaultDraftStorage(), []);
  const draftAutosave = useMemo(() => createDraftAutosave(draftStorage), [draftStorage]);
  const [notice, setNotice] = useState(null);
  const [member, setMember] = useState(null);
  const [queue, setQueue] = useState([]);
  const [cases, setCases] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [reveals, setReveals] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [revisions, setRevisions] = useState([]);
  const [draft, setDraft] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [contact, setContact] = useState(null);
  const [reviewContext, setReviewContext] = useState(null);
  const [singleReason, setSingleReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const expiry = useRef(null);
  const scrollPosition = useRef(0);
  const threadRequest = useRef(0);
  const loadRequest = useRef(0);
  const draftContextRef = useRef('');

  // Storage scope for a thread draft: community username (when known) plus
  // the thread id, so another account on this browser cannot restore it.
  const draftContextFor = (item) => {
    const thread = item?.threadId || item?.id || '';
    if (!thread) return '';
    return member?.username ? `${member.username}|${thread}` : thread;
  };

  const load = useCallback(async ({ skeleton = false } = {}) => {
    const requestId = ++loadRequest.current;
    if (skeleton) setLoading(true);
    try {
      const data = await loadCommunityWorkspace(api);
      if (requestId !== loadRequest.current) return;
      setMember(data.me);
      if (!data.me?.professional) {
        setQueue([]);
        setCases([]);
        setAlerts([]);
        setReveals([]);
        return;
      }
      setCases(data.cases);
      setQueue(data.queue);
      setAlerts(data.alerts);
      setReveals(data.reveals);
    } finally {
      if (requestId === loadRequest.current) setLoading(false);
    }
  }, [api]);

  async function run(task) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch {
      setError(errorText);
    } finally {
      setBusy(false);
    }
  }

  async function refreshCases() {
    const nextCases = await api('/professional/cases', undefined, { fresh: true });
    setCases(nextCases);
    setSelected((current) => current ? nextCases.find((item) => item.id === current.id) ?? current : current);
  }

  async function refreshQueueAndCases() {
    const [nextCases, nextQueue] = await Promise.all([
      api('/professional/cases', undefined, { fresh: true }),
      api('/professional/queue', undefined, { fresh: true }).catch(() => []),
    ]);
    setCases(nextCases);
    setQueue(nextQueue);
  }

  async function refreshReveals() {
    setReveals(await api('/professional/reveals', undefined, { fresh: true }).catch(() => []));
  }

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const nextNotice = await api('/notice');
        if (!live) return;
        setNotice(nextNotice);
        if (nextNotice.enabled) await load({ skeleton: true });
        else setLoading(false);
      } catch {
        if (live) {
          setError('Community access is unavailable. If you have not joined, review the consent notice.');
          setLoading(false);
        }
      }
    })();
    return () => {
      live = false;
      clearTimeout(expiry.current);
    };
  }, [api, load]);

  useEffect(() => {
    if (!member?.professional) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) load().catch(() => setError('Queue refresh failed. Please retry.'));
    }, 15000);
    return () => clearInterval(timer);
  }, [member?.professional, load]);

  useEffect(() => {
    const clear = () => {
      if (document.hidden) setContact(null);
    };
    document.addEventListener('visibilitychange', clear);
    return () => document.removeEventListener('visibilitychange', clear);
  }, []);

  // Leaving the workspace mid-draft: save the pending text before unmount.
  useEffect(() => () => draftAutosave.flush(), [draftAutosave]);

  async function open(item) {
    draftAutosave.flush();
    const requestId = ++threadRequest.current;
    scrollPosition.current = window.scrollY;
    setSelected(item);
    setContact(null);
    setReason('');
    draftContextRef.current = draftContextFor(item);
    setDraft(loadDraft(draftStorage, draftContextRef.current));
    setThreadLoading(true);
    try {
      const data = await loadCaseThread(api, item);
      if (requestId !== threadRequest.current) return;
      setMessages(data.messages);
      setRevisions(data.revisions);
      if (data.failed) setError('Some case details could not be loaded. Please refresh the conversation.');
    } finally {
      if (requestId === threadRequest.current) setThreadLoading(false);
    }
  }

  function closeThread() {
    draftAutosave.flush();
    threadRequest.current += 1;
    setSelected(null);
    setContact(null);
    setReviewContext(null);
    draftContextRef.current = '';
    setDraft('');
    requestAnimationFrame(() => window.scrollTo({ top: scrollPosition.current, behavior: 'smooth' }));
  }

  async function decision(id, value) {
    if (!reason.trim()) {
      setError('Write a reason for this decision.');
      return;
    }
    const reassessed = window.confirm('Confirm you reviewed the latest response status and assessed whether this decision is still necessary.');
    if (!reassessed) return;
    await request('/api/community/professional/reveals/decide', {
      method: 'POST',
      body: { id, decision: value, reason, reassessed, singleApproverReason: singleReason || undefined },
    });
    await refreshReveals();
    setContact(null);
    setReviewContext(null);
  }

  function updateDraft(text) {
    setDraft(text);
    if (draftContextRef.current) draftAutosave.schedule(draftContextRef.current, text);
  }

  async function sendMessage() {
    const requestId = threadRequest.current;
    const sentContext = draftContextRef.current;
    await api('/care/messages', { id: selected.threadId, body: draft });
    // Send succeeded: drop the local copy. If the send fails this line is
    // not reached, so the saved draft stays put for a retry or a later visit.
    if (sentContext) draftAutosave.clear(sentContext);
    if (requestId !== threadRequest.current) return;
    setDraft('');
    const nextMessages = await api(`/care/threads/${selected.threadId}/messages`, undefined, { fresh: true });
    if (requestId === threadRequest.current) setMessages(nextMessages);
  }

  async function loadMoreMessages() {
    if (!selected || loadingMore) return;
    const requestId = threadRequest.current;
    setLoadingMore(true);
    try {
      const older = await api(`/care/threads/${selected.threadId}/messages?before=${messages.at(-1).id}`);
      if (requestId === threadRequest.current) setMessages((current) => mergeMessages(current, older));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <main className="min-h-screen bg-canvas p-6 text-ink">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold text-ink">Community care workspace</h1>
            <p className="text-sm text-ink-soft">Private community review and outreach. Patient clinical records are separate.</p>
          </div>
          {busy && <p role="status" aria-live="polite" className="text-sm text-ink-3">Updating…</p>}
        </header>

        {error && (
          <p
            role="alert"
            className="fixed bottom-4 left-1/2 z-50 w-[min(92vw,42rem)] -translate-x-1/2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800 shadow-lg dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </p>
        )}

        {loading ? (
          <WorkspaceSkeleton />
        ) : (
          <>
            {!notice?.enabled && <p className="text-ink-3">Community support is not configured for launch yet.</p>}

            {notice?.enabled && !member && (
              <section className="space-y-3 rounded-xl bg-surface border border-line p-5">
                <p className="text-ink">{notice.text}</p>
                <button
                  className={button}
                  disabled={busy}
                  aria-busy={busy || undefined}
                  onClick={() => run(async () => {
                    await request('/api/community/enrol', { method: 'POST', body: { noticeVersion: notice.version } });
                    await load();
                  })}
                >
                  I understand and agree
                </button>
              </section>
            )}

            {member && !member.professional && <p className="text-ink-2">This workspace requires a verified community doctor or therapist role.</p>}
            {member?.moderator && <TagManager api={api} />}

            {member?.professional && (
              <>
                <button className={button} disabled={busy} aria-busy={busy || undefined} onClick={() => run(load)}>
                  Refresh queue
                </button>

                {alerts.map((alert) => (
                  <p key={alert.id} className="rounded bg-amber-100 dark:bg-amber-950/50 dark:text-amber-200 p-3 border border-amber-200 dark:border-amber-900/50">
                    Operational review needed: {alert.code}
                  </p>
                ))}

                <div className="grid gap-5 md:grid-cols-3">
                  <aside className="space-y-4">
                    <h2 className="font-semibold text-ink">Waiting for an on-call professional</h2>
                    {queue.map((item) => (
                      <div className={card} key={item.id}>
                        <p className="text-ink font-medium">{item.tier} review</p>
                        <button
                          className={`${button} mt-2`}
                          disabled={busy}
                          aria-busy={busy || undefined}
                          onClick={() => run(async () => {
                            await api('/professional/claim', { id: item.id });
                            await refreshQueueAndCases();
                          })}
                        >
                          Take this case
                        </button>
                      </div>
                    ))}

                    <h2 className="font-semibold text-ink">My open cases</h2>
                    {cases.map((item) => (
                      <button
                        key={item.id}
                        className={`${button} block w-full bg-surface text-left`}
                        disabled={busy}
                        aria-busy={busy || undefined}
                        onClick={() => run(() => open(item))}
                      >
                        {item.username} · {item.tier}
                        <br />
                        <span className="text-xs text-ink-3">{item.status}</span>
                      </button>
                    ))}

                    <h2 className="font-semibold text-ink">Reveal decisions</h2>
                    <p className="text-xs text-ink-3">Use the written reason below. Identity remains hidden until approval.</p>
                    {reveals.map((item) => (
                      <div key={item.id} className={`${card} space-y-2`}>
                        <button
                          className={button}
                          disabled={busy}
                          aria-busy={busy || undefined}
                          onClick={() => run(async () => setReviewContext(await request('/api/community/professional/reveals/context', { method: 'POST', body: { id: item.id } })))}
                        >
                          Review request context
                        </button>
                        <p className="text-body-sm text-ink-2">
                          {item.tier}; {item.responded ? 'response received—reassess' : 'no response recorded'}
                        </p>
                        <div className="flex gap-2">
                          <button className={button} disabled={busy || !reason.trim()} aria-busy={busy || undefined} onClick={() => run(() => decision(item.id, 'approve'))}>
                            Approve
                          </button>
                          <button className={button} disabled={busy || !reason.trim()} aria-busy={busy || undefined} onClick={() => run(() => decision(item.id, 'deny'))}>
                            Deny
                          </button>
                        </div>
                      </div>
                    ))}
                  </aside>

                  <section className="space-y-4 md:col-span-2">
                    <label className="block text-ink-2">
                      Written decision / outreach reason
                      <textarea
                        className="mt-1 block w-full rounded-lg border border-line bg-surface p-3 text-ink placeholder-ink-3"
                        value={reason}
                        maxLength={2000}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Describe the reason without identifying details."
                      />
                    </label>
                    <label className="block text-ink-2">
                      If using the clinic's single-approver policy, explain why a second approver is unavailable
                      <textarea
                        className="mt-1 block w-full rounded-lg border border-line bg-surface p-3 text-ink placeholder-ink-3"
                        value={singleReason}
                        onChange={(event) => setSingleReason(event.target.value)}
                        maxLength={2000}
                      />
                    </label>

                    {reviewContext && (
                      <aside className="rounded-xl border border-line bg-surface p-4 space-y-1">
                        <h2 className="font-semibold text-ink">Assigned reveal review</h2>
                        <p className="text-sm text-ink-3">
                          {reviewContext.tier} · {reviewContext.respondedAt ? 'Response received; reassessment required' : 'No response recorded'}
                        </p>
                        <p className="whitespace-pre-wrap text-ink">{reviewContext.content}</p>
                        {reviewContext.assessment.map((assessmentReason, index) => (
                          <p key={index} className="text-body-sm text-ink-2">{assessmentReason}</p>
                        ))}
                      </aside>
                    )}

                    {selected ? (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h2 className="text-xl font-semibold text-ink">{selected.username}</h2>
                            <p className="text-sm text-ink-3">
                              Response: {selected.respondedAt ? 'Received; assessment remains open' : 'Not recorded'}
                            </p>
                          </div>
                          <button className={button} onClick={closeThread}>Back to cases</button>
                        </div>

                        <button className={button} disabled={busy} aria-busy={busy || undefined} onClick={() => run(() => open(selected))}>
                          Refresh conversation
                        </button>

                        {threadLoading ? (
                          <ThreadSkeleton />
                        ) : (
                          <div className="space-y-3">
                            {messages.map((message) => (
                              <article key={message.id} className="rounded-xl bg-surface border border-line p-4">
                                <strong>{message.senderType === 'system' ? 'Care team' : message.username}</strong>
                                <p className="whitespace-pre-wrap text-ink mt-1">{message.body}</p>
                              </article>
                            ))}
                          </div>
                        )}

                        {!threadLoading && messages.length >= 50 && (
                          <button className={button} disabled={loadingMore} aria-busy={loadingMore || undefined} onClick={() => run(loadMoreMessages)}>
                            {loadingMore ? 'Loading…' : 'More messages'}
                          </button>
                        )}

                        <textarea
                          className="w-full rounded-lg border border-line bg-surface p-3 text-ink placeholder-ink-3"
                          value={draft}
                          maxLength={10000}
                          onChange={(event) => updateDraft(event.target.value)}
                          placeholder="Write a private message"
                        />
                        <button className={button} disabled={busy || !draft.trim()} aria-busy={busy || undefined} onClick={() => run(sendMessage)}>
                          Send private message
                        </button>

                        <div className="flex flex-wrap gap-2">
                          <button
                            className={button}
                            disabled={busy || !reason.trim()}
                            aria-busy={busy || undefined}
                            onClick={() => run(async () => {
                              await api('/professional/assess_case', { id: selected.id, eligible: true, reason });
                              await refreshCases();
                            })}
                          >
                            Record assessment: reveal review may be needed
                          </button>
                          <button
                            className={button}
                            disabled={busy || !reason.trim()}
                            aria-busy={busy || undefined}
                            onClick={() => run(async () => {
                              await api('/professional/assess_case', { id: selected.id, eligible: false, reason });
                              await refreshCases();
                            })}
                          >
                            Keep identity protected
                          </button>
                          <button
                            className={button}
                            disabled={busy || !reason.trim()}
                            aria-busy={busy || undefined}
                            onClick={() => run(async () => {
                              await api('/professional/close_case', { id: selected.id, reason });
                              closeThread();
                              await refreshCases();
                            })}
                          >
                            Close case with reason
                          </button>
                        </div>

                        {selected.revealRequestId && (
                          <button
                            className={button}
                            disabled={busy}
                            aria-busy={busy || undefined}
                            onClick={() => run(async () => {
                              const data = await request('/api/community/professional/reveals/contact', { method: 'POST', body: { id: selected.revealRequestId } });
                              setContact(data);
                              clearTimeout(expiry.current);
                              expiry.current = setTimeout(() => setContact(null), Math.max(0, new Date(data.expiresAt).getTime() - Date.now()));
                            })}
                          >
                            View approved contact details
                          </button>
                        )}

                        {contact && (
                          <aside className="rounded-lg border border-amber-500 bg-surface p-4">
                            <strong>Temporary access</strong>
                            <p>{contact.name}</p>
                            <p>{contact.phone}</p>
                            <button className={button} onClick={() => setContact(null)}>Hide details</button>
                          </aside>
                        )}

                        {revisions.map((revision) => (
                          <article key={revision.id} className="rounded-xl bg-surface border border-line p-4 space-y-1">
                            <h3 className="font-semibold text-ink">{revision.title}</h3>
                            <p className="whitespace-pre-wrap text-ink">{revision.body}</p>
                            <p className="text-xs text-ink-3">{revision.state} · {revision.tier}</p>
                            {revision.state === 'held' && (
                              <div className="flex gap-2 mt-2">
                                {[true, false].map((publish) => (
                                  <button
                                    key={String(publish)}
                                    className={button}
                                    disabled={busy || !reason.trim()}
                                    aria-busy={busy || undefined}
                                    onClick={() => run(async () => {
                                      const requestId = threadRequest.current;
                                      await api('/professional/review_revision', { id: selected.id, revisionId: revision.id, publish, reason });
                                      if (requestId !== threadRequest.current) return;
                                      setRevisions(await api(`/professional/cases/${selected.id}/revisions`, undefined, { fresh: true }));
                                    })}
                                  >
                                    {publish ? 'Approve publication' : 'Keep unpublished'}
                                  </button>
                                ))}
                              </div>
                            )}
                          </article>
                        ))}
                      </>
                    ) : (
                      <p className="text-ink-3">Select an assigned case to view its private conversation.</p>
                    )}
                  </section>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function TagManager({ api }) {
  const [tags, setTags] = useState([]);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const refresh = () => api('/moderator/tags')
    .then((nextTags) => { setTags(nextTags); setError(''); })
    .catch(() => setError('Tag access unavailable.'));

  useEffect(() => {
    refresh();
  }, []);

  async function save(tag) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await request('/api/community/moderator/tags', { method: 'POST', body: tag });
      setName('');
      setSlug('');
      await refresh();
    } catch {
      setError('Could not save the tag.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl bg-surface border border-line p-5">
      <h2 className="font-semibold text-ink">Manage community tags</h2>
      {error && <p role="alert" className="text-rose-500 text-sm">{error}</p>}
      <input
        className="rounded-lg border border-line bg-surface p-2 text-ink text-sm"
        aria-label="Tag name"
        placeholder="Tag name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={80}
      />
      <input
        className="rounded-lg border border-line bg-surface p-2 text-ink text-sm"
        aria-label="Tag slug"
        placeholder="short-tag-name"
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
        maxLength={60}
      />
      <button
        className={button}
        disabled={saving || !name.trim() || !/^[a-z0-9-]+$/.test(slug)}
        aria-busy={saving || undefined}
        onClick={() => save({ name, slug, active: true })}
      >
        {saving ? 'Saving…' : 'Save tag'}
      </button>
      {tags.map((tag) => (
        <div key={tag.id} className="flex gap-3 items-center">
          <span className="text-ink text-sm">{tag.name}</span>
          <button
            className={button}
            disabled={saving}
            aria-busy={saving || undefined}
            onClick={() => save({ name: tag.name, slug: tag.slug, active: !tag.active })}
          >
            {tag.active ? 'Deactivate' : 'Activate'}
          </button>
        </div>
      ))}
    </section>
  );
}
