import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Flag,
  HeartHandshake,
  Lock,
  Inbox,
  ArrowLeft,
  Send,
  Pencil,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { communityService, validateCommunityUsername } from '../../services/communityService';
import { useToast } from '../../context/ToastContext';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';

const AVATAR_PALETTE = [
  'bg-amber-100 text-amber-900',
  'bg-sky-100 text-sky-900',
  'bg-purple-100 text-purple-900',
  'bg-emerald-100 text-emerald-900',
];

function CommunityAvatar({ username = '?', size = 'md' }) {
  const sum = Array.from(username).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const palette = AVATAR_PALETTE[sum % AVATAR_PALETTE.length];
  const dims = size === 'sm' ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm';
  return (
    <div
      aria-hidden="true"
      className={`${dims} ${palette} rounded-full flex items-center justify-center font-bold shrink-0 border-2 border-raised shadow-xs`}
    >
      {username.charAt(0).toUpperCase() || '?'}
    </div>
  );
}

function formatWhen(value) {
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export default function PatientCommunityPage() {
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [notice, setNotice] = useState(null);
  const [member, setMember] = useState(null);
  const [canChooseUsername, setCanChooseUsername] = useState(false);

  const [tab, setTab] = useState('feed'); // 'feed' | 'mine' | 'inbox'
  const [tags, setTags] = useState([]);
  const [selectedTag, setSelectedTag] = useState(null);
  const [search, setSearch] = useState('');
  const [posts, setPosts] = useState([]);
  const [hasMorePosts, setHasMorePosts] = useState(false);

  // Thread detail state
  const [activePost, setActivePost] = useState(null);
  const [comments, setComments] = useState([]);
  const [repliesByParent, setRepliesByParent] = useState({});
  const [replyDraft, setReplyDraft] = useState('');
  const [replyParentId, setReplyParentId] = useState(null);
  const [editingComment, setEditingComment] = useState(null);

  // Modals
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingPost, setEditingPost] = useState(null);
  const [usernameModalOpen, setUsernameModalOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState(null); // { id, targetType }

  // Care Inbox state
  const [careThreads, setCareThreads] = useState([]);
  const [activeThread, setActiveThread] = useState(null);
  const [careMessages, setCareMessages] = useState([]);
  const [careDraft, setCareDraft] = useState('');
  const pollRef = useRef(null);

  const loadUsernameStatus = useCallback(async () => {
    try {
      const status = await communityService.getUsernameStatus();
      setCanChooseUsername(Boolean(status?.canChooseUsername));
    } catch {
      setCanChooseUsername(false);
    }
  }, []);

  const loadFeed = useCallback(
    async ({ more = false, own = tab === 'mine', tag = selectedTag } = {}) => {
      const before = more && posts.length > 0 ? posts[posts.length - 1]?.id : undefined;
      const [fetchedTags, fetchedPosts] = await Promise.all([
        communityService.getTags(),
        communityService.getFeed({ tag: own ? undefined : tag, before, own }),
      ]);
      const tagList = Array.isArray(fetchedTags) ? fetchedTags : [];
      const postList = Array.isArray(fetchedPosts) ? fetchedPosts : [];
      setTags(tagList);
      setPosts((prev) => (more ? [...prev, ...postList] : postList));
      setHasMorePosts(!own && postList.length >= 20);
    },
    [tab, selectedTag, posts]
  );

  const loadInbox = useCallback(async () => {
    const list = await communityService.getCareThreads();
    setCareThreads(Array.isArray(list) ? list : []);
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const n = await communityService.getNotice();
      setNotice(n);
      if (!n?.enabled) {
        setLoading(false);
        return;
      }
      try {
        const me = await communityService.getMe();
        setMember(me);
        await Promise.all([loadUsernameStatus(), loadFeed({ own: false, tag: null })]);
      } catch (err) {
        if (err?.status !== 403) throw err;
        setMember(null);
      }
    } catch (err) {
      setError(
        err?.status === 503
          ? 'Community is currently unavailable. Please contact your clinic directly if you need support.'
          : err?.message || 'Could not load community.'
      );
    } finally {
      setLoading(false);
    }
  }, [loadFeed, loadUsernameStatus]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Poll active care thread every 20s when visible
  useEffect(() => {
    if (!activeThread || tab !== 'inbox') return undefined;
    pollRef.current = setInterval(() => {
      if (document.hidden) return;
      communityService
        .getCareMessages(activeThread.id)
        .then((list) => setCareMessages(Array.isArray(list) ? list : []))
        .catch(() => {});
    }, 20000);
    return () => clearInterval(pollRef.current);
  }, [activeThread, tab]);

  const handleEnrol = async () => {
    if (!notice?.version) return;
    setBusy(true);
    setError('');
    try {
      await communityService.enrol(notice.version);
      await bootstrap();
      showToast('Welcome to the anonymous peer-support community.', 'success');
    } catch (err) {
      setError(err?.message || 'Could not complete enrolment.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchTab = async (nextTab) => {
    setTab(nextTab);
    setActivePost(null);
    setActiveThread(null);
    setBusy(true);
    try {
      if (nextTab === 'inbox') {
        await loadInbox();
      } else {
        await loadFeed({ own: nextTab === 'mine', tag: nextTab === 'mine' ? null : selectedTag });
      }
    } catch (err) {
      showToast(err?.message || 'Could not load view.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openPost = async (item) => {
    setBusy(true);
    setReplyDraft('');
    setReplyParentId(null);
    setEditingComment(null);
    try {
      if (tab === 'mine' && item.state && item.state !== 'published') {
        setActivePost(item);
        setComments([]);
        setRepliesByParent({});
        return;
      }
      const [fresh, commentList] = await Promise.all([
        communityService.getPost(item.id),
        communityService.getComments(item.id),
      ]);
      if (!fresh) {
        showToast('This post is no longer available.', 'info');
        return;
      }
      setActivePost(fresh);
      setComments(Array.isArray(commentList) ? commentList : []);
      setRepliesByParent({});
    } catch (err) {
      showToast(err?.message || 'Could not open discussion.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const loadChildReplies = async (parentId) => {
    if (!activePost) return;
    try {
      const list = await communityService.getComments(activePost.id, { parentId });
      setRepliesByParent((prev) => ({
        ...prev,
        [parentId]: Array.isArray(list) ? list : [],
      }));
    } catch (err) {
      showToast(err?.message || 'Could not load replies.', 'error');
    }
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!activePost || !replyDraft.trim()) return;
    setBusy(true);
    try {
      if (editingComment) {
        await communityService.editComment({ id: editingComment.id, body: replyDraft });
        showToast('Reply updated and submitted for review.', 'success');
      } else {
        await communityService.createComment({
          postId: activePost.id,
          parentId: replyParentId,
          body: replyDraft,
        });
        showToast('Reply submitted for review.', 'success');
      }
      setReplyDraft('');
      setReplyParentId(null);
      setEditingComment(null);
      await openPost(activePost);
    } catch (err) {
      showToast(err?.message || 'Could not send reply.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveComment = async (commentId) => {
    setBusy(true);
    try {
      await communityService.removeComment(commentId);
      showToast('Reply removed.');
      await openPost(activePost);
    } catch (err) {
      showToast(err?.message || 'Could not remove reply.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePost = async (postId) => {
    setBusy(true);
    try {
      await communityService.removePost(postId);
      showToast('Post removed.');
      setActivePost(null);
      await loadFeed();
    } catch (err) {
      showToast(err?.message || 'Could not remove post.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleHelpRequest = async (id, targetType) => {
    setBusy(true);
    try {
      await communityService.requestHelp({ id, targetType });
      showToast('Support request sent to the care team.', 'success');
    } catch (err) {
      showToast(err?.message || 'Could not send support request.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openCareThread = async (thread) => {
    setBusy(true);
    try {
      const list = await communityService.getCareMessages(thread.id);
      setActiveThread(thread);
      setCareMessages(Array.isArray(list) ? list : []);
      if (!thread.closed) {
        communityService.respondToCareThread({ id: thread.id, kind: 'opened' }).catch(() => {});
      }
    } catch (err) {
      showToast(err?.message || 'Could not open care conversation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCareQuickRespond = async (kind) => {
    if (!activeThread) return;
    setBusy(true);
    try {
      await communityService.respondToCareThread({ id: activeThread.id, kind });
      showToast(kind === 'help' ? 'Care team notified that you need help.' : 'Response recorded.', 'success');
      const list = await communityService.getCareMessages(activeThread.id);
      setCareMessages(Array.isArray(list) ? list : []);
    } catch (err) {
      showToast(err?.message || 'Could not send response.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendCareMessage = async (e) => {
    e.preventDefault();
    if (!activeThread || !careDraft.trim()) return;
    setBusy(true);
    try {
      await communityService.sendCareMessage({ id: activeThread.id, body: careDraft });
      setCareDraft('');
      const list = await communityService.getCareMessages(activeThread.id);
      setCareMessages(Array.isArray(list) ? list : []);
    } catch (err) {
      showToast(err?.message || 'Could not send message.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts.filter((p) => {
      if (selectedTag && tab === 'feed') {
        const hasTag = (p.tags || []).some((t) => t.id === selectedTag);
        if (!hasTag) return false;
      }
      if (!q) return true;
      const haystack = [
        p.title,
        p.body,
        p.username,
        ...(p.tags || []).map((t) => t.name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [posts, selectedTag, tab, search]);

  if (loading) {
    return (
      <div className="py-6 space-y-4 max-w-4xl mx-auto">
        <Skeleton className="h-12 w-2/3 rounded-lg" />
        <Skeleton className="h-36 w-full rounded-card" />
        <Skeleton className="h-36 w-full rounded-card" />
      </div>
    );
  }

  if (error && !notice?.enabled) {
    return (
      <div className="py-8 max-w-2xl mx-auto">
        <Card className="p-6 text-center space-y-3">
          <h1 className="text-xl font-bold text-ink">Community Support</h1>
          <p className="text-sm text-ink-soft">{error}</p>
          <Button variant="secondary" onClick={bootstrap}>
            Try again
          </Button>
        </Card>
      </div>
    );
  }

  if (!notice?.enabled) {
    return (
      <div className="py-8 max-w-2xl mx-auto">
        <EmptyState
          icon={<MessageCircle size={22} />}
          title="Community is not open yet"
          description="Peer support is currently not configured. Please reach out to your clinic directly if you need anything."
        />
      </div>
    );
  }

  // Enrolment / Consent Gate
  if (!member) {
    return (
      <div className="py-8 max-w-2xl mx-auto">
        <Card className="p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-primary-light text-primary flex items-center justify-center shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-ink">Anonymous Peer Support</h1>
              <p className="text-sm text-ink-soft">Separate from your clinical chart</p>
            </div>
          </div>

          <div className="rounded-xl bg-canvas p-4 text-sm text-ink leading-relaxed whitespace-pre-wrap border border-ink-soft/10">
            {notice.text}
          </div>

          {error && (
            <p role="alert" className="text-sm text-attention font-medium">
              {error}
            </p>
          )}

          <Button onClick={handleEnrol} loading={busy} className="w-full sm:w-auto">
            I understand and agree
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="py-6 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <CommunityAvatar username={member.username} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-ink">Peer Community</h1>
              <Badge variant="primary" className="text-xs">
                @{member.username}
              </Badge>
              {!canChooseUsername && (
                <span className="inline-flex items-center gap-1 text-xs text-ink-soft" title="Username is locked">
                  <Lock size={12} /> Locked
                </span>
              )}
            </div>
            <p className="text-sm text-ink-soft">
              Share experiences anonymously. Avoid names, phone numbers, or addresses.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canChooseUsername && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setUsernameModalOpen(true)}
            >
              Choose username
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => {
              setEditingPost(null);
              setComposerOpen(true);
            }}
          >
            <Plus size={16} className="mr-1" /> New post
          </Button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-ink-soft/10 pb-2 overflow-x-auto">
        {[
          { id: 'feed', label: 'Community Feed', icon: MessageCircle },
          { id: 'mine', label: 'My Posts', icon: Pencil },
          { id: 'inbox', label: 'Care Inbox', icon: Inbox },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSwitchTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-primary text-white'
                  : 'bg-raised text-ink-soft hover:text-ink border border-ink-soft/15'
              }`}
            >
              <Icon size={15} />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* CARE INBOX TAB */}
      {tab === 'inbox' ? (
        activeThread ? (
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setActiveThread(null)}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
              >
                <ArrowLeft size={16} /> Back to Care Inbox
              </button>
              <Button size="sm" variant="secondary" onClick={() => openCareThread(activeThread)} disabled={busy}>
                <RefreshCw size={14} className="mr-1" /> Refresh
              </Button>
            </div>

            <div className="border-b border-ink-soft/10 pb-3">
              <h2 className="font-bold text-ink">Private Care Conversation</h2>
              <p className="text-xs text-ink-soft">
                {activeThread.closed ? 'This conversation is closed.' : 'Messages here are private between you and the care team.'}
              </p>
            </div>

            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              {careMessages.length === 0 ? (
                <p className="text-sm text-ink-soft">No messages yet.</p>
              ) : (
                careMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-3 text-sm ${
                      m.own
                        ? 'bg-primary-light/70 ml-6'
                        : 'bg-canvas border border-ink-soft/10 mr-6'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-ink-soft mb-1">
                      <span className="font-semibold text-ink">
                        {m.senderType === 'system' ? 'Care team' : m.username || 'Care professional'}
                      </span>
                      <span>{formatWhen(m.createdAt)}</span>
                    </div>
                    <p className="text-ink whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))
              )}
            </div>

            {!activeThread.closed && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => handleCareQuickRespond('okay')}
                  >
                    I'm okay
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => handleCareQuickRespond('help')}
                  >
                    I need help
                  </Button>
                </div>

                <form onSubmit={handleSendCareMessage} className="flex gap-2">
                  <input
                    type="text"
                    value={careDraft}
                    onChange={(e) => setCareDraft(e.target.value)}
                    placeholder="Write a private message…"
                    maxLength={10000}
                    className="flex-1 rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <Button type="submit" disabled={busy || !careDraft.trim()}>
                    <Send size={15} />
                  </Button>
                </form>
              </>
            )}
          </Card>
        ) : careThreads.length === 0 ? (
          <EmptyState
            icon={<Inbox size={22} />}
            title="Your care inbox is empty"
            description="If you request support or a care team member reaches out, private messages will appear here."
          />
        ) : (
          <div className="space-y-3">
            {careThreads.map((t) => (
              <Card
                key={t.id}
                className="p-4 flex items-center justify-between gap-3 cursor-pointer hover:border-primary/40 transition-colors"
                onClick={() => openCareThread(t)}
              >
                <div className="min-w-0">
                  <p className="font-bold text-ink truncate">
                    {t.title || 'Care team message'}
                  </p>
                  <p className="text-xs text-ink-soft">
                    {t.closed ? 'Closed' : 'Open'} · {formatWhen(t.updatedAt || t.createdAt)}
                  </p>
                </div>
                <Badge variant={t.closed ? 'neutral' : 'primary'}>
                  {t.closed ? 'Closed' : 'Open'}
                </Badge>
              </Card>
            ))}
          </div>
        )
      ) : activePost ? (
        /* POST THREAD DETAIL */
        <Card className="p-5 sm:p-6 space-y-5">
          <button
            type="button"
            onClick={() => setActivePost(null)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            <ArrowLeft size={16} /> Back to {tab === 'mine' ? 'My Posts' : 'Feed'}
          </button>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2.5">
                <CommunityAvatar username={activePost.username || member.username} size="sm" />
                <div>
                  <p className="text-sm font-bold text-ink">@{activePost.username || member.username}</p>
                  <p className="text-xs text-ink-soft">{formatWhen(activePost.createdAt)}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {activePost.own && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditingPost(activePost);
                        setComposerOpen(true);
                      }}
                    >
                      <Pencil size={14} className="mr-1" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => handleRemovePost(activePost.id)}
                    >
                      <Trash2 size={14} className="mr-1" /> Delete
                    </Button>
                  </>
                )}
                {!activePost.own && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setReportTarget({ id: activePost.id, targetType: 'post' })}
                    >
                      <Flag size={14} className="mr-1" /> Report
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => handleHelpRequest(activePost.id, 'post')}
                    >
                      <HeartHandshake size={14} className="mr-1" /> Care check-in
                    </Button>
                  </>
                )}
              </div>
            </div>

            <h2 className="text-xl font-bold text-ink">{activePost.title}</h2>
            <p className="text-sm text-ink whitespace-pre-wrap leading-relaxed">{activePost.body}</p>

            {(activePost.tags || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activePost.tags.map((t) => (
                  <Badge key={t.id} variant="neutral" className="text-xs">
                    #{t.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {/* Reply Composer */}
          {(!activePost.state || activePost.state === 'published') && (
            <form onSubmit={handleSendReply} className="border-t border-ink-soft/10 pt-4 space-y-2">
              {(replyParentId || editingComment) && (
                <div className="flex items-center justify-between text-xs text-primary font-medium">
                  <span>
                    {editingComment ? 'Editing your reply' : 'Replying to a comment'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyParentId(null);
                      setEditingComment(null);
                      setReplyDraft('');
                    }}
                    className="underline"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <textarea
                rows={3}
                maxLength={10000}
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder="Share kindly. Avoid names, phone numbers, or locations."
                className="w-full rounded-xl border border-ink-soft/20 bg-canvas p-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <Button type="submit" size="sm" disabled={busy || !replyDraft.trim()}>
                {editingComment ? 'Save reply' : 'Send reply'}
              </Button>
            </form>
          )}

          {/* Comments List */}
          <div className="space-y-3 border-t border-ink-soft/10 pt-4">
            <h3 className="font-bold text-sm text-ink">
              Replies ({comments.length})
            </h3>
            {comments.length === 0 ? (
              <p className="text-sm text-ink-soft">No replies yet. Be the first to share a supportive note.</p>
            ) : (
              comments.map((c) => {
                const nested = repliesByParent[c.id];
                return (
                  <div key={c.id} className="rounded-xl bg-canvas p-4 space-y-2 border border-ink-soft/10">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CommunityAvatar username={c.username || '?'} size="sm" />
                        <span className="text-xs font-bold text-ink">@{c.username}</span>
                        <span className="text-xs text-ink-soft">{formatWhen(c.createdAt)}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingComment(null);
                            setReplyParentId(c.id);
                          }}
                          className="text-primary font-semibold hover:underline"
                        >
                          Reply
                        </button>
                        {c.own ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingComment(c);
                                setReplyDraft(c.body || '');
                              }}
                              className="text-ink-soft hover:text-ink"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveComment(c.id)}
                              className="text-attention hover:underline"
                            >
                              Delete
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReportTarget({ id: c.id, targetType: 'comment' })}
                            className="text-ink-soft hover:text-ink"
                          >
                            Report
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-ink whitespace-pre-wrap">{c.body}</p>

                    {!nested && (c.replyCount > 0 || c.hasReplies) && (
                      <button
                        type="button"
                        onClick={() => loadChildReplies(c.id)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        View replies
                      </button>
                    )}

                    {Array.isArray(nested) && nested.length > 0 && (
                      <div className="pl-4 border-l-2 border-primary/20 space-y-2 mt-2">
                        {nested.map((r) => (
                          <div key={r.id} className="rounded-lg bg-raised p-3 text-sm space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-ink">@{r.username}</span>
                              <span className="text-ink-soft">{formatWhen(r.createdAt)}</span>
                            </div>
                            <p className="text-ink whitespace-pre-wrap">{r.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Card>
      ) : (
        /* FEED OR MY POSTS LIST */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search topics, posts, or usernames…"
                className="w-full rounded-xl border border-ink-soft/20 bg-raised pl-9 pr-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => loadFeed({ own: tab === 'mine', tag: selectedTag })}
            >
              <RefreshCw size={14} className="mr-1" /> Refresh
            </Button>
          </div>

          {tab === 'feed' && tags.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedTag(null);
                  loadFeed({ own: false, tag: null });
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                  selectedTag === null
                    ? 'bg-primary text-white'
                    : 'bg-raised border border-ink-soft/15 text-ink-soft hover:text-ink'
                }`}
              >
                All topics
              </button>
              {tags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedTag(t.id);
                    loadFeed({ own: false, tag: t.id });
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                    selectedTag === t.id
                      ? 'bg-primary text-white'
                      : 'bg-raised border border-ink-soft/15 text-ink-soft hover:text-ink'
                  }`}
                >
                  #{t.name}
                </button>
              ))}
            </div>
          )}

          {filteredPosts.length === 0 ? (
            <EmptyState
              icon={<MessageCircle size={22} />}
              title={tab === 'mine' ? 'You have not posted yet' : 'No posts match your filter'}
              description={
                tab === 'mine'
                  ? 'Share a question or encouragement whenever you are ready.'
                  : 'Try clearing the search or choosing another topic.'
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredPosts.map((p) => (
                <Card
                  key={p.id}
                  onClick={() => openPost(p)}
                  className="p-5 cursor-pointer hover:border-primary/40 transition-colors space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <CommunityAvatar username={p.username || member.username} size="sm" />
                      <span className="text-xs font-bold text-ink">@{p.username || member.username}</span>
                      <span className="text-xs text-ink-soft">{formatWhen(p.createdAt)}</span>
                    </div>
                    {p.state && p.state !== 'published' && (
                      <Badge variant="warning" className="text-xs">
                        {p.state === 'held' ? 'Under review' : p.state}
                      </Badge>
                    )}
                  </div>

                  <h2 className="text-base font-bold text-ink">{p.title}</h2>
                  <p className="text-sm text-ink-soft line-clamp-3 whitespace-pre-wrap">{p.body}</p>

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {(p.tags || []).map((t) => (
                        <Badge key={t.id} variant="neutral" className="text-xs">
                          #{t.name}
                        </Badge>
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs text-ink-soft font-medium">
                      <MessageCircle size={13} />
                      {p.commentCount ?? 0}
                    </span>
                  </div>
                </Card>
              ))}

              {hasMorePosts && (
                <div className="text-center pt-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => loadFeed({ more: true })}
                  >
                    Load more posts
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Post Composer Modal */}
      <PostComposerModal
        open={composerOpen}
        onClose={() => {
          setComposerOpen(false);
          setEditingPost(null);
        }}
        tags={tags}
        existing={editingPost}
        onSaved={async () => {
          setComposerOpen(false);
          setEditingPost(null);
          setActivePost(null);
          await loadFeed({ own: tab === 'mine', tag: selectedTag });
        }}
      />

      {/* Username Chooser Modal */}
      <UsernameModal
        open={usernameModalOpen}
        onClose={() => setUsernameModalOpen(false)}
        currentUsername={member.username}
        onSaved={async () => {
          setUsernameModalOpen(false);
          await bootstrap();
        }}
      />

      {/* Report Modal */}
      <ReportModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
      />
    </div>
  );
}

function PostComposerModal({ open, onClose, tags, existing, onSaved }) {
  const { showToast } = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selectedTags, setSelectedTags] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(existing?.title || '');
      setBody(existing?.body || '');
      setSelectedTags((existing?.tags || []).map((t) => t.id));
    }
  }, [open, existing]);

  const toggleTag = (id) => {
    setSelectedTags((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 10 ? [...prev, id] : prev
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSaving(true);
    try {
      if (existing) {
        await communityService.editPost({
          id: existing.id,
          title,
          body,
          tags: selectedTags,
        });
      } else {
        await communityService.createPost({
          title,
          body,
          tags: selectedTags,
        });
      }
      showToast('Submitted. You can follow its status in My Posts.', 'success');
      await onSaved();
    } catch (err) {
      showToast(err?.message || 'Could not submit post.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={existing ? 'Edit post' : 'New anonymous post'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-ink-soft">
          Avoid names, phone numbers, clinics, and locations. Posts are checked for safety before publishing.
        </p>

        <div>
          <label className="block text-sm font-medium text-ink mb-1">Title</label>
          <input
            type="text"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Summarize your question or thought"
            className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-1">Details</label>
          <textarea
            required
            rows={5}
            maxLength={10000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share what is on your mind…"
            className="w-full rounded-lg border border-ink-soft/20 bg-canvas p-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        {tags.length > 0 && (
          <div>
            <span className="block text-sm font-medium text-ink mb-1.5">Topics (up to 10)</span>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => {
                const active = selectedTags.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTag(t.id)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      active
                        ? 'bg-primary text-white'
                        : 'bg-canvas border border-ink-soft/20 text-ink-soft'
                    }`}
                  >
                    #{t.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={!title.trim() || !body.trim()}>
            {existing ? 'Save changes' : 'Submit post'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function UsernameModal({ open, onClose, currentUsername, onSaved }) {
  const { showToast } = useToast();
  const [username, setUsername] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setUsername(currentUsername || '');
  }, [open, currentUsername]);

  const validationError = validateCommunityUsername(username);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (validationError) return;
    setSaving(true);
    try {
      await communityService.chooseUsername(username);
      showToast('Anonymous username saved and locked.', 'success');
      await onSaved();
    } catch (err) {
      showToast(err?.message || 'Could not save username.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Choose your anonymous username">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-ink-soft">
          You can choose a custom anonymous username <strong>once</strong>. After saving, it is locked so your privacy stays protected.
        </p>

        <div>
          <label className="block text-sm font-medium text-ink mb-1">Username</label>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={32}
            placeholder="e.g. sunny_mama_24"
            className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
          />
          {validationError && (
            <p className="text-xs text-attention mt-1">{validationError}</p>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={Boolean(validationError)}>
            Save & lock username
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ReportModal({ target, onClose }) {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const submitReport = async (category) => {
    if (!target) return;
    setSaving(true);
    try {
      await communityService.report({
        id: target.id,
        targetType: target.targetType,
        category,
      });
      showToast('Your report has been received. Thank you for looking out.', 'success');
      onClose();
    } catch (err) {
      showToast(err?.message || 'Could not submit report.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(target)} onClose={onClose} title="Report a concern">
      <div className="space-y-3">
        <p className="text-sm text-ink-soft">
          Choose why you are flagging this {target?.targetType === 'comment' ? 'reply' : 'post'}:
        </p>
        <Button
          variant="secondary"
          className="w-full justify-start"
          disabled={saving}
          onClick={() => submitReport('worried')}
        >
          I'm worried about this person
        </Button>
        <Button
          variant="secondary"
          className="w-full justify-start"
          disabled={saving}
          onClick={() => submitReport('abuse')}
        >
          This is abusive or inappropriate
        </Button>
      </div>
    </Modal>
  );
}
