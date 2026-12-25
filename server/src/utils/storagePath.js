const { z } = require('zod');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

/**
 * Validates that a storagePath strictly matches `<ownerUuid>/<safeFilename>`,
 * rejecting null bytes, backslashes, leading slashes, and `..` traversal.
 */
function isSafeStoragePath(storagePath) {
  if (typeof storagePath !== 'string' || !storagePath) return false;
  if (storagePath.includes('\0') || storagePath.includes('\\')) return false;
  if (storagePath.startsWith('/') || storagePath.endsWith('/')) return false;
  if (storagePath.includes('..')) return false;

  const parts = storagePath.split('/');
  if (parts.length !== 2) return false;

  const [ownerId, filename] = parts;
  if (!UUID_RE.test(ownerId)) return false;
  if (!FILENAME_RE.test(filename) || filename === '.' || filename === '..') return false;
  return true;
}

/**
 * Validates that `storagePath` is safe AND prefixed by `<expectedOwnerId>/`.
 */
function isOwnedStoragePath(storagePath, expectedOwnerId) {
  if (!expectedOwnerId || !UUID_RE.test(String(expectedOwnerId))) return false;
  if (!isSafeStoragePath(storagePath)) return false;
  return storagePath.startsWith(`${expectedOwnerId}/`);
}

const safeStoragePathSchema = z
  .string()
  .min(1, 'storagePath is required')
  .refine(isSafeStoragePath, 'Invalid storagePath format: expected <ownerId>/<filename>');

module.exports = {
  isSafeStoragePath,
  isOwnedStoragePath,
  safeStoragePathSchema,
};
