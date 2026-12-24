import { request } from './apiClient.js';

const pendingKeys = new Map();

function makeRequestKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function get(path) {
  return request(`/api/community${path}`);
}

async function send(path, body = {}, key) {
  const fingerprint = JSON.stringify([path, body]);
  if (!pendingKeys.has(fingerprint)) {
    pendingKeys.set(fingerprint, key || makeRequestKey());
  }
  const requestKey = pendingKeys.get(fingerprint);
  try {
    const result = await request(`/api/community${path}`, {
      method: 'POST',
      body: { ...body, requestKey },
    });
    pendingKeys.delete(fingerprint);
    return result;
  } catch (err) {
    // Keep key on transient network failures so retries remain idempotent;
    // clear on 4xx validation errors so edited payloads get a fresh key.
    if (err?.status && err.status >= 400 && err.status < 500) {
      pendingKeys.delete(fingerprint);
    }
    throw err;
  }
}

const RESERVED_PREFIXES = ['admin', 'doctor', 'dr_', 'therapist', 'moderator', 'medbrief'];

/**
 * Validates an anonymous community username against server rules.
 * Returns null if valid, or a user-friendly error message.
 */
export function validateCommunityUsername(raw) {
  const value = (raw || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,31}$/.test(value)) {
    return 'Use 3–32 characters: start with a letter, using only lowercase letters, numbers, or underscores.';
  }
  if (/[0-9]{7}/.test(value)) {
    return 'Avoid 7 or more consecutive digits so phone numbers cannot be guessed.';
  }
  if (RESERVED_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    return 'That prefix is reserved for care team or moderator roles.';
  }
  return null;
}

export const communityService = {
  getNotice() {
    return get('/notice');
  },

  enrol(noticeVersion) {
    return request('/api/community/enrol', {
      method: 'POST',
      body: { noticeVersion },
    });
  },

  getMe() {
    return get('/me');
  },

  getUsernameStatus() {
    return get('/username/status');
  },

  chooseUsername(username) {
    return send('/username', { username: username.trim().toLowerCase() });
  },

  getTags() {
    return get('/tags');
  },

  getFeed({ tag, before, own = false } = {}) {
    if (own) return get('/posts/mine');
    const params = new URLSearchParams();
    if (tag) params.set('tag', tag);
    if (before) params.set('before', before);
    const qs = params.toString();
    return get(`/posts${qs ? `?${qs}` : ''}`);
  },

  async getPost(id) {
    const rows = await get(`/posts/${id}`);
    return Array.isArray(rows) ? rows[0] ?? null : rows;
  },

  createPost({ title, body, tags = [] }) {
    return send('/posts', { title: title.trim(), body: body.trim(), tags });
  },

  editPost({ id, title, body, tags = [] }) {
    return send('/posts/edit', { id, title: title.trim(), body: body.trim(), tags });
  },

  removePost(id) {
    return send('/posts/remove', { id });
  },

  getComments(postId, { parentId, before } = {}) {
    const params = new URLSearchParams();
    if (parentId) params.set('parentId', parentId);
    if (before) params.set('before', before);
    const qs = params.toString();
    return get(`/posts/${postId}/comments${qs ? `?${qs}` : ''}`);
  },

  createComment({ postId, parentId = null, body }) {
    return send('/comments', {
      postId,
      ...(parentId ? { parentId } : {}),
      body: body.trim(),
    });
  },

  editComment({ id, body }) {
    return send('/comments/edit', { id, body: body.trim() });
  },

  removeComment(id) {
    return send('/comments/remove', { id });
  },

  report({ id, targetType, category }) {
    return send('/reports', { id, targetType, category });
  },

  requestHelp({ id, targetType }) {
    return send('/help', { id, targetType });
  },

  getCareThreads() {
    return get('/care/threads');
  },

  getCareMessages(threadId, { before } = {}) {
    const qs = before ? `?before=${encodeURIComponent(before)}` : '';
    return get(`/care/threads/${threadId}/messages${qs}`);
  },

  respondToCareThread({ id, kind }) {
    return send('/care/respond', { id, kind });
  },

  sendCareMessage({ id, body }) {
    return send('/care/messages', { id, body: body.trim() });
  },
};
