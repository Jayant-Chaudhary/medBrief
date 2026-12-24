import { Link } from 'react-router-dom';
import { Sparkles, Calendar } from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { computeGestationalWeek } from '../../utils/prenatalQuestions';

export function getPregnancyMilestone(week) {
  if (week < 6) {
    return {
      fruit: 'Poppy seed',
      emoji: '🌱',
      lengthCm: 0.2,
      highlight: 'Tiny embryo is nestling safely and early cell structures are forming.',
    };
  }
  if (week < 10) {
    return {
      fruit: 'Raspberry',
      emoji: '🫐',
      lengthCm: 1.6,
      highlight: 'Tiny webbed fingers and toes are forming with rapid brain development.',
    };
  }
  if (week < 14) {
    return {
      fruit: 'Lime',
      emoji: '🍋',
      lengthCm: 5.4,
      highlight: 'Baby can move fingers and curl toes; facial features are taking shape.',
    };
  }
  if (week < 18) {
    return {
      fruit: 'Avocado',
      emoji: '🥑',
      lengthCm: 11.6,
      highlight: 'Baby’s eyes can make small movements and early hearing is developing.',
    };
  }
  if (week < 22) {
    return {
      fruit: 'Banana',
      emoji: '🍌',
      lengthCm: 25.0,
      highlight: 'Halfway milestone! You may start feeling gentle fluttering kicks.',
    };
  }
  if (week < 26) {
    return {
      fruit: 'Ear of corn',
      emoji: '🌽',
      lengthCm: 30.0,
      highlight: 'Baby’s hearing is sharp; they can hear your voice and heartbeat.',
    };
  }
  if (week < 28) {
    return {
      fruit: 'Eggplant',
      emoji: '🍆',
      lengthCm: 35.0,
      highlight: 'Baby is practicing gentle breathing motions and opening their eyes.',
    };
  }
  if (week < 32) {
    return {
      fruit: 'Acorn squash',
      emoji: '🥬',
      lengthCm: 38.0,
      highlight: 'Entering Trimester 3! Rapid brain and sleep-wake cycles are underway.',
    };
  }
  if (week < 36) {
    return {
      fruit: 'Jicama',
      emoji: '🥥',
      lengthCm: 43.0,
      highlight: 'Baby has full fingernails and hair; bones are fully hardening.',
    };
  }
  if (week < 39) {
    return {
      fruit: 'Papaya',
      emoji: '🍈',
      lengthCm: 48.0,
      highlight: 'Lungs are nearly mature; baby is settling comfortably for arrival.',
    };
  }
  return {
    fruit: 'Watermelon',
    emoji: '🍉',
    lengthCm: 51.0,
    highlight: 'Full term! Baby is fully formed and ready to meet the world.',
  };
}

export default function PregnancyMilestoneCard({ dueDateString }) {
  const week = computeGestationalWeek(dueDateString);

  if (!week) {
    return (
      <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-primary-light/40 border-primary/20">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-primary-light text-primary flex items-center justify-center shrink-0">
            <Calendar size={20} />
          </div>
          <div>
            <h2 className="font-bold text-ink">Pregnancy Milestone Tracker</h2>
            <p className="text-sm text-ink-soft">
              Add your expected due date in your profile to see weekly baby growth milestones.
            </p>
          </div>
        </div>
        <Link
          to="/profile"
          className="text-sm font-bold text-primary hover:underline shrink-0"
        >
          Set due date →
        </Link>
      </Card>
    );
  }

  const milestone = getPregnancyMilestone(week);
  const trimester = week <= 13 ? 1 : week <= 27 ? 2 : 3;
  const progress = Math.min(100, Math.round((week / 40) * 100));

  return (
    <Card className="p-5 sm:p-6 bg-gradient-to-br from-primary-light/60 to-raised border-primary/20 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            role="img"
            aria-label={milestone.fruit}
            className="text-3xl sm:text-4xl w-12 h-12 rounded-2xl bg-raised flex items-center justify-center shadow-xs border border-ink-soft/10"
          >
            {milestone.emoji}
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-ink">Week {week}</h2>
              <Badge variant="primary">Trimester {trimester}</Badge>
            </div>
            <p className="text-sm font-medium text-primary flex items-center gap-1">
              <Sparkles size={14} /> Size of a {milestone.fruit} (~{milestone.lengthCm} cm)
            </p>
          </div>
        </div>
      </div>

      <p className="text-sm text-ink leading-relaxed">{milestone.highlight}</p>

      <div className="space-y-1">
        <div className="w-full h-2 rounded-full bg-raised overflow-hidden border border-ink-soft/10">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex justify-between text-xs text-ink-soft">
          <span>Week 1</span>
          <span>{progress}% of 40 weeks</span>
        </div>
      </div>
    </Card>
  );
}
