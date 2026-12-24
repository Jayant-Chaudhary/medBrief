import { Link } from 'react-router-dom';
import { Heart, Sparkles } from 'lucide-react';
import { Card } from '../ui/Card';

/** General pregnancy information only. This is not medical advice or a diagnosis. */
export const PREGNANCY_MILESTONES = Object.freeze([
  { beforeWeek: 6, fruit: 'Poppy seed', emoji: '🌱', lengthCm: 0.2, highlight: 'Tiny embryo is nestling safely and early cell structures are forming.' },
  { beforeWeek: 10, fruit: 'Raspberry', emoji: '🫐', lengthCm: 1.6, highlight: 'Tiny webbed fingers and toes are forming with rapid brain development.' },
  { beforeWeek: 14, fruit: 'Lime', emoji: '🍋', lengthCm: 5.4, highlight: 'Baby can move fingers and curl toes; facial features are taking shape.' },
  { beforeWeek: 18, fruit: 'Avocado', emoji: '🥑', lengthCm: 11.6, highlight: 'Baby’s eyes can make small movements and early hearing is developing.' },
  { beforeWeek: 22, fruit: 'Banana', emoji: '🍌', lengthCm: 25.0, highlight: 'Halfway milestone! You may start feeling gentle fluttering kicks.' },
  { beforeWeek: 26, fruit: 'Ear of corn', emoji: '🌽', lengthCm: 30.0, highlight: 'Baby’s hearing is sharp; they can hear your voice and heartbeat.' },
  { beforeWeek: 28, fruit: 'Eggplant', emoji: '🍆', lengthCm: 35.0, highlight: 'Baby is practicing gentle breathing motions and opening their eyes.' },
  { beforeWeek: 32, fruit: 'Acorn squash', emoji: '🥬', lengthCm: 38.0, highlight: 'Entering Trimester 3! Rapid brain and sleep-wake cycles are underway.' },
  { beforeWeek: 36, fruit: 'Jicama', emoji: '🥥', lengthCm: 43.0, highlight: 'Baby has full fingernails and hair; bones are fully hardening.' },
  { beforeWeek: 39, fruit: 'Papaya', emoji: '🍈', lengthCm: 48.0, highlight: 'Lungs are nearly mature; baby is settling comfortably for arrival.' },
  { beforeWeek: Infinity, fruit: 'Watermelon', emoji: '🍉', lengthCm: 51.0, highlight: 'Full term! Baby is fully formed and ready to meet the world.' },
]);

export function milestoneForWeek(week) {
  return PREGNANCY_MILESTONES.find((milestone) => week < milestone.beforeWeek) ?? PREGNANCY_MILESTONES.at(-1);
}

function parseDate(value) {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function pregnancyProgress(dueDate, today = new Date()) {
  const edd = parseDate(dueDate);
  if (!edd) return null;
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const eddMidnight = new Date(edd.getFullYear(), edd.getMonth(), edd.getDate());
  const daysRemaining = Math.round((eddMidnight - todayMidnight) / 86400000);
  const gestationalDays = 280 - daysRemaining;
  const week = Math.min(42, Math.max(1, Math.floor(gestationalDays / 7)));
  const trimester = week <= 13 ? 1 : week <= 27 ? 2 : 3;
  return {
    week,
    trimester,
    daysRemaining,
    progress: Math.min(1, Math.max(0, gestationalDays / 280)),
    milestone: milestoneForWeek(week),
  };
}

function daysLabel(daysRemaining) {
  if (daysRemaining > 0) return `${daysRemaining} day${daysRemaining === 1 ? '' : 's'} to go`;
  if (daysRemaining === 0) return 'Due today!';
  return 'Past due date';
}

/**
 * Weekly growth comparison and trimester progress for the patient home page.
 * Ported from the Android pregnancy milestone card.
 */
export default function PregnancyMilestoneCard({ dueDate = null, today = new Date(), onSetDueDate = null }) {
  const progress = pregnancyProgress(dueDate, today);

  if (!progress) {
    return (
      <Card className="p-5" aria-label="Pregnancy milestone">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Heart size={22} />
          </div>
          <div className="min-w-0">
            <h2 className="font-bold text-ink">Track Baby’s Milestones</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Add your estimated due date in your profile to see weekly growth comparisons and trimester progress.
            </p>
            {onSetDueDate ? (
              <button type="button" onClick={onSetDueDate} className="mt-2 text-sm font-bold text-primary hover:underline">
                Set due date →
              </button>
            ) : (
              <Link to="/profile" className="mt-2 inline-block text-sm font-bold text-primary hover:underline">
                Set due date →
              </Link>
            )}
          </div>
        </div>
      </Card>
    );
  }

  const { week, trimester, daysRemaining, progress: value, milestone } = progress;

  return (
    <Card className="p-5" aria-label="Pregnancy milestone">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-extrabold text-primary">Week {week}</span>
        <span className="text-sm font-semibold text-ink">
          Trimester {trimester} • {daysLabel(daysRemaining)}
        </span>
      </div>

      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-canvas"
        role="progressbar"
        aria-label="Pregnancy progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
      >
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round(value * 100)}%` }} />
      </div>

      <div className="mt-4 flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-line bg-canvas text-2xl" aria-hidden="true">
          {milestone.emoji}
        </div>
        <div className="min-w-0">
          <p className="font-bold text-ink">
            Baby is about the size of a {milestone.fruit.toLowerCase()} (~{milestone.lengthCm.toFixed(1)} cm)
          </p>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{milestone.highlight}</p>
        </div>
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-3">
        <Sparkles size={13} className="shrink-0" />
        General pregnancy information, not medical advice.
      </p>
    </Card>
  );
}
