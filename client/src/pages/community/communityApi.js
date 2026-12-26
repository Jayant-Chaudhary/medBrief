import { request } from '../../services/apiClient';
import { createRequestDeduper } from './communityData.js';

const newKey = () => globalThis.crypto?.randomUUID?.()
  || `community-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Community requests share one deduper so a double-click or a re-render cannot
 * fire the same read or write twice. Writes keep a stable request key until
 * the request settles, preserving the server's idempotency contract.
 */
export function createCommunityApi(requestFn = request) {
  const dedupe = createRequestDeduper();
  const pendingKeys = new Map();

  return async function api(path, body, { fresh = false } = {}) {
    if (body === undefined) {
      const read = () => requestFn(`/api/community${path}`);
      return fresh ? read() : dedupe(`GET ${path}`, read);
    }
    const fingerprint = JSON.stringify([path, body]);
    if (!pendingKeys.has(fingerprint)) pendingKeys.set(fingerprint, newKey());
    const requestKey = pendingKeys.get(fingerprint);
    try {
      return await dedupe(`POST ${fingerprint}`, () => requestFn(`/api/community${path}`, {
        method: 'POST',
        body: { ...body, requestKey },
      }));
    } finally {
      pendingKeys.delete(fingerprint);
    }
  };
}
