import { describe, it, expect } from 'vitest';
import {
  COMMUNITY_I18N,
  STAGE_FILTERS,
  saveCommunityDraft,
  loadCommunityDraft,
  clearCommunityDraft,
  loadMutedTags,
  saveMutedTags,
  hasContentWarning,
  filterCommunityPosts,
} from '../utils/communityHelpers';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

describe('Community local-only draft auto-save', () => {
  it('saves, loads, and clears unsent drafts without touching network', () => {
    const storage = createMemoryStorage();
    saveCommunityDraft({ title: 'Sleep tips', body: 'Pillows helped me', tags: ['t1'] }, storage);
    const loaded = loadCommunityDraft(storage);
    expect(loaded).toMatchObject({
      title: 'Sleep tips',
      body: 'Pillows helped me',
      tags: ['t1'],
    });

    clearCommunityDraft(storage);
    expect(loadCommunityDraft(storage)).toBeNull();
  });

  it('does not persist empty drafts', () => {
    const storage = createMemoryStorage();
    saveCommunityDraft({ title: '   ', body: '', tags: [] }, storage);
    expect(loadCommunityDraft(storage)).toBeNull();
  });
});

describe('Community topic muting, stage filtering, and multi-tag search', () => {
  const syntheticPosts = [
    {
      id: 'p1',
      title: 'First trimester nausea',
      body: 'Ginger tea helped in week 8.',
      username: 'sunny_leaf',
      tags: [{ id: 't-nausea', name: 'Nausea' }],
    },
    {
      id: 'p2',
      title: 'Hospital bag checklist',
      body: 'Preparing for third trimester delivery.',
      username: 'calm_river',
      tags: [{ id: 't-prep', name: 'Birth Prep' }],
    },
    {
      id: 'p3',
      title: 'Coping after miscarriage',
      body: 'Looking for gentle peer support.',
      username: 'hopeful_star',
      tags: [{ id: 't-support', name: 'Support' }],
    },
  ];

  it('saves and loads muted tag ids', () => {
    const storage = createMemoryStorage();
    saveMutedTags(['t-support'], storage);
    expect(loadMutedTags(storage)).toEqual(['t-support']);
  });

  it('hides posts with muted tags and supports multi-tag filtering', () => {
    const visible = filterCommunityPosts({
      posts: syntheticPosts,
      mutedTags: ['t-support'],
      selectedTags: ['t-nausea', 't-prep'],
    });
    expect(visible.map((p) => p.id)).toEqual(['p1', 'p2']);
  });

  it('filters posts by pregnancy stage', () => {
    const thirdTri = filterCommunityPosts({
      posts: syntheticPosts,
      stageFilter: 'trimester3',
    });
    expect(thirdTri.map((p) => p.id)).toEqual(['p2']);
  });

  it('detects sensitive topics for optional content warning toggle', () => {
    expect(hasContentWarning(syntheticPosts[2])).toBe(true);
    expect(hasContentWarning(syntheticPosts[0])).toBe(false);
  });
});

describe('Community bilingual guidelines & UI copy', () => {
  it('provides matching English and Hindi keys including emergency reminder', () => {
    expect(Object.keys(COMMUNITY_I18N.hi)).toEqual(Object.keys(COMMUNITY_I18N.en));
    expect(STAGE_FILTERS.every((s) => s.labelEn && s.labelHi)).toBe(true);
  });
});
