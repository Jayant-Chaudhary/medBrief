/**
 * Privacy-safe Community helpers (Issue #7):
 * - Local-only unsent post draft auto-save (never touches clinical records or analytics)
 * - Topic muting & optional content warning detection
 * - Multi-tag & pregnancy stage filtering
 * - Bilingual (English / Hindi) community UI copy & pinned guidelines
 *
 * Safety rule: Support, never diagnosis. Synthetic data only in tests.
 */

const DRAFT_STORAGE_KEY = 'medbrief_community_post_draft';
const MUTED_TAGS_STORAGE_KEY = 'medbrief_community_muted_tags';
const LANG_STORAGE_KEY = 'medbrief_community_lang';

const SENSITIVE_CONTENT_TERMS = [
  'loss',
  'miscarriage',
  'stillbirth',
  'bleeding',
  'hemorrhage',
  'hospitalized',
  'icu',
  'panic',
  'self-harm',
  'trauma',
];

export const STAGE_FILTERS = [
  { id: 'all', labelEn: 'All stages', labelHi: 'सभी चरण', keywords: [] },
  {
    id: 'trimester1',
    labelEn: '1st Trimester',
    labelHi: 'पहली तिमाही',
    keywords: ['first trimester', '1st trimester', 'early pregnancy', 'morning sickness', 'week 4', 'week 8', 'week 12'],
  },
  {
    id: 'trimester2',
    labelEn: '2nd Trimester',
    labelHi: 'दूसरी तिमाही',
    keywords: ['second trimester', '2nd trimester', 'anatomy scan', 'kicks', 'week 16', 'week 20', 'week 24'],
  },
  {
    id: 'trimester3',
    labelEn: '3rd Trimester',
    labelHi: 'तीसरी तिमाही',
    keywords: ['third trimester', '3rd trimester', 'labor', 'birth plan', 'contractions', 'week 30', 'week 36'],
  },
  {
    id: 'postpartum',
    labelEn: 'Postpartum',
    labelHi: 'प्रसवोत्तर',
    keywords: ['postpartum', 'newborn', 'recovery', 'breastfeeding', 'feeding', 'after birth'],
  },
];

export const COMMUNITY_I18N = {
  en: {
    title: 'Peer Community',
    subtitle: 'Share experiences anonymously. Avoid names, phone numbers, or addresses.',
    guidelinesTitle: 'Community Guidelines & Safety Reminder',
    guidelinesBody:
      'This space is for peer encouragement and shared experiences — it never replaces medical care or provides a diagnosis. Keep everyone safe by leaving out real names, phone numbers, clinics, and locations.',
    emergencyReminder:
      'If you have urgent symptoms (such as heavy bleeding, severe headache/vision changes, or reduced baby movement), contact your clinic or emergency services right away.',
    draftRestored: 'Unsent draft restored (saved locally on this device only)',
    discardDraft: 'Discard draft',
    mutedTopicsLabel: 'Muted topics',
    contentWarningTitle: 'Sensitive topic — tap to view',
    contentWarningDesc: 'This post mentions a sensitive topic. You can choose whether to read it.',
    showPost: 'Show post',
    hidePost: 'Hide',
    allTopics: 'All topics',
  },
  hi: {
    title: 'सहयोग समुदाय',
    subtitle: 'अपना अनुभव गुमनाम रूप से साझा करें। नाम, फ़ोन नंबर या पता न लिखें।',
    guidelinesTitle: 'समुदाय दिशानिर्देश और सुरक्षा सूचना',
    guidelinesBody:
      'यह स्थान केवल आपसी सहयोग और अनुभव साझा करने के लिए है — यह चिकित्सकीय सलाह या निदान का विकल्प नहीं है। कृपया असली नाम, फ़ोन नंबर, क्लिनिक या स्थान न लिखें।',
    emergencyReminder:
      'यदि आपको गंभीर लक्षण हैं (जैसे अधिक रक्तस्राव, तेज़ सिरदर्द/धुंधला दिखना, या बच्चे की हलचल कम होना), तो तुरंत अपने क्लिनिक या आपातकालीन सेवा से संपर्क करें।',
    draftRestored: 'अधूरा ड्राफ़्ट वापस लाया गया (केवल इस डिवाइस पर सुरक्षित)',
    discardDraft: 'ड्राफ़्ट हटाएं',
    mutedTopicsLabel: 'म्यूट किए गए विषय',
    contentWarningTitle: 'संवेदनशील विषय — देखने के लिए टैप करें',
    contentWarningDesc: 'इस पोस्ट में एक संवेदनशील विषय है। आप इसे पढ़ना चुन सकते हैं।',
    showPost: 'पोस्ट देखें',
    hidePost: 'छिपाएं',
    allTopics: 'सभी विषय',
  },
};

export function loadCommunityLang(storage = globalThis.localStorage) {
  try {
    const val = storage?.getItem(LANG_STORAGE_KEY);
    return val === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export function saveCommunityLang(lang, storage = globalThis.localStorage) {
  try {
    storage?.setItem(LANG_STORAGE_KEY, lang === 'hi' ? 'hi' : 'en');
  } catch {
    // Ignore storage errors
  }
}

export function saveCommunityDraft(draft, storage = globalThis.localStorage) {
  try {
    const title = String(draft?.title || '');
    const body = String(draft?.body || '');
    const tags = Array.isArray(draft?.tags) ? draft.tags : [];
    if (!title.trim() && !body.trim() && tags.length === 0) {
      storage?.removeItem(DRAFT_STORAGE_KEY);
      return;
    }
    storage?.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({ title, body, tags, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadCommunityDraft(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || (!parsed.title?.trim() && !parsed.body?.trim())) return null;
    return {
      title: String(parsed.title || ''),
      body: String(parsed.body || ''),
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return null;
  }
}

export function clearCommunityDraft(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadMutedTags(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(MUTED_TAGS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMutedTags(tagIds, storage = globalThis.localStorage) {
  try {
    storage?.setItem(MUTED_TAGS_STORAGE_KEY, JSON.stringify(Array.isArray(tagIds) ? tagIds : []));
  } catch {
    // Ignore storage errors
  }
}

export function hasContentWarning(post) {
  if (!post) return false;
  if (post.contentWarning) return true;
  const text = `${post.title || ''} ${post.body || ''}`.toLowerCase();
  return SENSITIVE_CONTENT_TERMS.some((term) => text.includes(term));
}

export function filterCommunityPosts({
  posts = [],
  selectedTags = [],
  stageFilter = 'all',
  mutedTags = [],
  search = '',
} = {}) {
  const q = search.trim().toLowerCase();
  const stage = STAGE_FILTERS.find((s) => s.id === stageFilter);

  return posts.filter((p) => {
    const postTagIds = (p.tags || []).map((t) => t.id);

    // Hide posts carrying any muted tag
    if (mutedTags.length > 0 && postTagIds.some((id) => mutedTags.includes(id))) {
      return false;
    }

    // Multi-tag filter: post must match at least one selected tag when tags are selected
    if (selectedTags.length > 0 && !postTagIds.some((id) => selectedTags.includes(id))) {
      return false;
    }

    const haystack = [
      p.title,
      p.body,
      p.username,
      ...(p.tags || []).map((t) => t.name),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    // Stage/trimester filter
    if (stage && stage.keywords.length > 0) {
      if (!stage.keywords.some((kw) => haystack.includes(kw))) {
        return false;
      }
    }

    // Keyword search
    if (q && !haystack.includes(q)) {
      return false;
    }

    return true;
  });
}
