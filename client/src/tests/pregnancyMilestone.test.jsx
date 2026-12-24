import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PregnancyMilestoneCard, {
  milestoneForWeek,
  pregnancyProgress,
} from '../components/home/PregnancyMilestoneCard.jsx';

vi.mock('react-router-dom', () => ({
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

describe('PregnancyMilestoneCard', () => {
  it('shows the due-date prompt when the profile has no due date', () => {
    const html = renderToStaticMarkup(<PregnancyMilestoneCard dueDate={null} />);
    expect(html).toContain('Track Baby’s Milestones');
    expect(html).toContain('Add your estimated due date');
    expect(html).toContain('Set due date');
    expect(html).toContain('href="/profile"');
  });

  it('computes gestational week, trimester and milestone from the due date', () => {
    const progress = pregnancyProgress('2026-12-31', new Date(2026, 7, 1));
    expect(progress.week).toBe(18);
    expect(progress.trimester).toBe(2);
    expect(progress.daysRemaining).toBe(152);
    expect(progress.milestone.fruit).toBe('Banana');

    const html = renderToStaticMarkup(
      <PregnancyMilestoneCard dueDate="2026-12-31" today={new Date(2026, 7, 1)} />
    );
    expect(html).toContain('Week 18');
    expect(html).toContain('Trimester 2');
    expect(html).toContain('152 days to go');
    expect(html).toContain('banana');
    expect(html).toContain('Halfway milestone');
    expect(html).toContain('not medical advice');
  });

  it('handles a past due date without inventing a negative week', () => {
    const progress = pregnancyProgress('2026-01-01', new Date(2026, 1, 1));
    expect(progress.week).toBe(42);
    expect(progress.trimester).toBe(3);
    expect(progress.milestone.fruit).toBe('Watermelon');

    const html = renderToStaticMarkup(
      <PregnancyMilestoneCard dueDate="2026-01-01" today={new Date(2026, 1, 1)} />
    );
    expect(html).toContain('Past due date');
  });

  it('selects the milestone at each week boundary', () => {
    expect(milestoneForWeek(5).fruit).toBe('Poppy seed');
    expect(milestoneForWeek(6).fruit).toBe('Raspberry');
    expect(milestoneForWeek(18).fruit).toBe('Banana');
    expect(milestoneForWeek(22).fruit).toBe('Ear of corn');
    expect(milestoneForWeek(39).fruit).toBe('Watermelon');
  });
});
