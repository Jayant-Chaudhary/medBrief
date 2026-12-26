import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import HealthMetricsCard, { buildManualMetric, mergeManualMetric } from '../components/home/HealthMetricsCard.jsx';

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock('../services/patientService', () => ({
  patientService: {
    getDeviceMetrics: vi.fn(),
    getDeviceMetricsTrajectory: vi.fn(),
    syncDeviceMetrics: vi.fn(),
  },
}));

const metrics = [{
  metric_date: '2026-11-03',
  steps: 6800,
  resting_heart_rate: 75,
  sleep_minutes: 450,
  blood_pressure_systolic: 120,
  blood_pressure_diastolic: 80,
  weight_kg: 65,
}];

const trajectory = {
  hasData: true,
  avgRecentSteps: 6450,
  stepsTrendPercent: 4,
  avgRestingHr: 76.5,
  peakRestingHr: 82,
  avgSleepHours: 7.4,
  latestBp: { systolic: 142, diastolic: 92 },
  latestWeight: 68.5,
  flags: ['A recent reading may be worth reviewing'],
};

describe('HealthMetricsCard', () => {
  it('shows the empty state when no home data has been synced', () => {
    const html = renderToStaticMarkup(
      <HealthMetricsCard initialMetrics={[]} initialTrajectory={{ hasData: false, flags: [] }} />
    );
    expect(html).toContain('Physical activity &amp; home readings');
    expect(html).toContain('No home readings yet');
    expect(html).toContain('Log today’s reading');
    expect(html).toContain('never diagnose');
  });

  it('renders steps, resting pulse, sleep, blood pressure and weight', () => {
    const html = renderToStaticMarkup(
      <HealthMetricsCard initialMetrics={metrics} initialTrajectory={trajectory} />
    );
    expect(html).toContain('6,450');
    expect(html).toContain('+4% vs prior week');
    expect(html).toContain('76.5 bpm');
    expect(html).toContain('Peak 82 bpm');
    expect(html).toContain('7.4 hrs');
    expect(html).toContain('142/92 mmHg');
    expect(html).toContain('68.5 kg');
    expect(html).toContain('Some recent changes may be worth mentioning');
    expect(html).toContain('never diagnose');
  });

  it('builds a bounded manual metric from sleep, weight and blood pressure', () => {
    const built = buildManualMetric(
      { sleepHours: '7.5', weightKg: '65', systolic: '120', diastolic: '80' },
      { metricDate: '2026-11-04' }
    );
    expect(built.error).toBeUndefined();
    expect(built.metric).toEqual({
      metricDate: '2026-11-04',
      source: 'manual',
      sleepMinutes: 450,
      weightKg: 65,
      bloodPressureSystolic: 120,
      bloodPressureDiastolic: 80,
    });
  });

  it('preserves earlier same-day manual fields when adding another reading', () => {
    const merged = mergeManualMetric(
      { metric_date: '2026-11-04', source: 'manual', steps: 5000, sleep_minutes: 420, blood_pressure_systolic: 118, blood_pressure_diastolic: 76 },
      { metricDate: '2026-11-04', source: 'manual', weightKg: 65 }
    );
    expect(merged).toEqual({
      metricDate: '2026-11-04',
      source: 'manual',
      steps: 5000,
      sleepMinutes: 420,
      bloodPressureSystolic: 118,
      bloodPressureDiastolic: 76,
      weightKg: 65,
    });
  });

  it('rejects empty, half-entered and out-of-range readings', () => {
    expect(buildManualMetric({ sleepHours: '', weightKg: '', systolic: '', diastolic: '' }).error)
      .toContain('at least one');
    expect(buildManualMetric({ sleepHours: '', weightKg: '', systolic: '120', diastolic: '' }).error)
      .toContain('both systolic and diastolic');
    expect(buildManualMetric({ sleepHours: '25', weightKg: '', systolic: '', diastolic: '' }).error)
      .toContain('0 and 24');
    expect(buildManualMetric({ sleepHours: '', weightKg: '10', systolic: '', diastolic: '' }).error)
      .toContain('20 and 300');
    expect(buildManualMetric({ sleepHours: '', weightKg: '', systolic: '300', diastolic: '80' }).error)
      .toContain('50 and 260');
  });
});
