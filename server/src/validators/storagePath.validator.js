const { z } = require('zod');

const SAFE_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Checks that a storage object path strictly matches `<ownerId>/<filename>`
 * with no traversal segments, leading slashes, backslashes, null bytes, or
 * nested paths. When `expectedOwnerId` is provided, the owner prefix must
 * match it exactly.
 */
function isValidStoragePath(storagePath, expectedOwnerId) {
  if (typeof storagePath !== 'string' || storagePath.length === 0) return false;
  if (
    storagePath.includes('\0') ||
    storagePath.includes('\\') ||
    storagePath.startsWith('/') ||
    storagePath.includes('..')
  ) {
    return false;
  }

  const parts = storagePath.split('/');
  if (parts.length !== 2) return false;

  const [ownerSegment, filename] = parts;
  if (!SAFE_SEGMENT_RE.test(ownerSegment) || !SAFE_SEGMENT_RE.test(filename)) {
    return false;
  }

  if (expectedOwnerId !== undefined) {
    if (typeof expectedOwnerId !== 'string' || expectedOwnerId.length === 0) return false;
    return ownerSegment === expectedOwnerId;
  }

  return true;
}

const storagePathSchema = z
  .string()
  .min(1)
  .refine((value) => isValidStoragePath(value), {
    message: 'storagePath must be in the format <ownerId>/<filename>',
  });

module.exports = { isValidStoragePath, storagePathSchema };
