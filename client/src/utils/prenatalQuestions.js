/**
 * Prenatal Check-In Question Bank & Emergency Flag Helpers.
 * Aligned with mobile/lib/features/checkin/prenatal_questions.dart.
 *
 * Safety rule: Flags and prioritizes; never states a diagnosis.
 */

export const PRENATAL_QUESTIONS = [
  // Physical / Obstetric
  {
    key: 'fetal_movement',
    dimension: 'physical',
    title: "Baby's Movements",
    prompt: 'Are you feeling your baby move and kick regularly throughout the day?',
    answerType: 'boolean',
    isRedFlagTrigger: true,
    flagIfTrue: false, // "No" is a red flag
    minWeek: 24,
  },
  {
    key: 'severe_headache_vision',
    dimension: 'physical',
    title: 'Headache & Vision',
    prompt:
      'Have you experienced a persistent, severe headache that does not ease with rest, or visual spots/blurriness?',
    answerType: 'boolean',
    isRedFlagTrigger: true,
    flagIfTrue: true,
  },
  {
    key: 'bleeding_fluid_leak',
    dimension: 'physical',
    title: 'Bleeding or Fluid Leakage',
    prompt:
      'Have you noticed any vaginal bleeding, sudden spotting, or watery fluid leaking?',
    answerType: 'boolean',
    isRedFlagTrigger: true,
    flagIfTrue: true,
  },
  {
    key: 'sudden_swelling',
    dimension: 'physical',
    title: 'Sudden Swelling',
    prompt:
      'Have you noticed sudden puffiness or swelling in your face, fingers, or hands?',
    answerType: 'boolean',
    isRedFlagTrigger: true,
    flagIfTrue: true,
    minWeek: 20,
  },
  {
    key: 'contractions_cramping',
    dimension: 'physical',
    title: 'Contractions or Cramps',
    prompt:
      'Are you experiencing painful contractions, intense cramps, or tightenings occurring regularly (more than 4 in an hour)?',
    answerType: 'boolean',
    isRedFlagTrigger: true,
    flagIfTrue: true,
    minWeek: 22,
  },

  // Mental / Emotional
  {
    key: 'mood_positivity',
    dimension: 'mental',
    title: 'Emotional Well-Being',
    prompt: 'Over the past week, how has your mood and emotional resilience been?',
    answerType: 'scale',
    scaleMinLabel: 'Struggling / Low',
    scaleMaxLabel: 'Calm & Positive',
  },
  {
    key: 'anxiety_overwhelmed',
    dimension: 'mental',
    title: 'Anxiety & Worry',
    prompt: 'Have you felt anxious, panicked, or excessively worried without a clear reason?',
    answerType: 'scale',
    scaleMinLabel: 'Not at all',
    scaleMaxLabel: 'Constantly / Severe',
  },
  {
    key: 'sleep_restfulness',
    dimension: 'mental',
    title: 'Sleep Quality',
    prompt: 'How has your sleep quality been lately (apart from regular bathroom visits)?',
    answerType: 'scale',
    scaleMinLabel: 'Severe Insomnia',
    scaleMaxLabel: 'Deep & Restful',
  },

  // Medical / Daily Routine
  {
    key: 'prenatal_supplements',
    dimension: 'medical',
    title: 'Prenatal Vitamins',
    prompt:
      'Have you taken your daily prenatal vitamins, iron, and prescribed supplements as instructed?',
    answerType: 'boolean',
    isRedFlagTrigger: false,
  },
  {
    key: 'dizziness_breathlessness',
    dimension: 'medical',
    title: 'Dizziness & Breathlessness',
    prompt:
      'Have you experienced severe lightheadedness upon standing or unusual breathlessness at rest?',
    answerType: 'boolean',
    isRedFlagTrigger: true,
    flagIfTrue: true,
  },

  // Doctor Agenda
  {
    key: 'patient_agenda',
    dimension: 'concern',
    title: 'Questions for Your Doctor',
    prompt:
      'What is the #1 question or concern you want to make sure your doctor addresses at your next visit?',
    answerType: 'text',
  },
];

export const QUICK_PULSE_DISCOMFORTS = [
  'Fatigue',
  'Nausea',
  'Backache',
  'Heartburn',
  'Swelling',
  'Headache',
  'Mild cramps',
  'Trouble sleeping',
];

const EMERGENCY_CONCERN_TERMS = [
  'bleeding',
  'hemorrhage',
  'no movement',
  'not moving',
  'reduced movement',
  'vision',
  'blurry',
  'severe headache',
  'water broke',
  'fluid leak',
  'contractions',
  'chest pain',
  'fainting',
  'breathless',
];

export function getQuestionsForWeek(gestationalWeek) {
  return PRENATAL_QUESTIONS.filter((q) => {
    if (gestationalWeek == null) return true;
    if (q.minWeek != null && gestationalWeek < q.minWeek) return false;
    if (q.maxWeek != null && gestationalWeek > q.maxWeek) return false;
    return true;
  });
}

export function isRedFlagAnswer(question, boolValue) {
  if (!question?.isRedFlagTrigger) return false;
  if (typeof boolValue !== 'boolean') return false;
  return boolValue === question.flagIfTrue;
}

export function shouldInterceptConcern({ severity, description = '' }) {
  if (severity === 'severe') return true;
  const lower = description.toLowerCase();
  return EMERGENCY_CONCERN_TERMS.some((term) => lower.includes(term));
}

export function computeGestationalWeek(dueDateString, now = new Date()) {
  if (!dueDateString) return null;
  const edd = new Date(dueDateString);
  if (Number.isNaN(edd.getTime())) return null;
  const diffMs = edd.getTime() - now.getTime();
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const week = 40 - Math.floor(daysRemaining / 7);
  if (week < 1) return 1;
  if (week > 45) return 45;
  return week;
}
