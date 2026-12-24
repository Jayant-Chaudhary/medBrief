import { useCallback, useEffect, useState } from 'react';
import { Activity, Footprints, HeartPulse, Moon, Plus, RefreshCw, Scale } from 'lucide-react';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { useToast } from '../../context/ToastContext';
import { patientService } from '../../services/patientService';

const EMPTY_FORM = { sleepHours: '', weightKg: '', systolic: '', diastolic: '' };
const todayIso = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const hasValue = (value) => value !== '' && value != null;

/**
 * Builds one manual device-metric row. Kept pure so the range checks are
 * testable without a DOM. The server repeats these checks.
 */
export function buildManualMetric(values, { metricDate = todayIso() } = {}) {
  const metric = { metricDate, source: 'manual' };
  const hasSleep = hasValue(values.sleepHours);
  const hasWeight = hasValue(values.weightKg);
  const hasSystolic = hasValue(values.systolic);
  const hasDiastolic = hasValue(values.diastolic);

  if (!hasSleep && !hasWeight && !hasSystolic && !hasDiastolic) {
    return { error: 'Enter at least one reading.' };
  }
  if (hasSystolic !== hasDiastolic) {
    return { error: 'Enter both systolic and diastolic blood pressure.' };
  }

  if (hasSleep) {
    const hours = Number(values.sleepHours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) return { error: 'Sleep must be between 0 and 24 hours.' };
    metric.sleepMinutes = Math.round(hours * 60);
  }
  if (hasWeight) {
    const weight = Number(values.weightKg);
    if (!Number.isFinite(weight) || weight < 20 || weight > 300) return { error: 'Weight must be between 20 and 300 kg.' };
    metric.weightKg = weight;
  }
  if (hasSystolic) {
    const systolic = Number(values.systolic);
    const diastolic = Number(values.diastolic);
    if (!Number.isInteger(systolic) || systolic < 50 || systolic > 260) {
      return { error: 'Systolic pressure must be between 50 and 260 mmHg.' };
    }
    if (!Number.isInteger(diastolic) || diastolic < 30 || diastolic > 180) {
      return { error: 'Diastolic pressure must be between 30 and 180 mmHg.' };
    }
    metric.bloodPressureSystolic = systolic;
    metric.bloodPressureDiastolic = diastolic;
  }

  return { metric };
}

/** Keep earlier same-day manual fields when the patient adds another reading. */
export function mergeManualMetric(existing, metric) {
  if (!existing) return metric;
  return {
    metricDate: metric.metricDate,
    source: 'manual',
    ...(existing.steps != null && { steps: existing.steps }),
    ...(existing.distance_meters != null && { distanceMeters: existing.distance_meters }),
    ...(existing.active_minutes != null && { activeMinutes: existing.active_minutes }),
    ...(existing.resting_heart_rate != null && { restingHeartRate: existing.resting_heart_rate }),
    ...(existing.sleep_minutes != null && { sleepMinutes: existing.sleep_minutes }),
    ...(existing.weight_kg != null && { weightKg: existing.weight_kg }),
    ...(existing.blood_pressure_systolic != null && { bloodPressureSystolic: existing.blood_pressure_systolic }),
    ...(existing.blood_pressure_diastolic != null && { bloodPressureDiastolic: existing.blood_pressure_diastolic }),
    ...(existing.blood_glucose_mg_dl != null && { bloodGlucoseMgDl: existing.blood_glucose_mg_dl }),
    ...metric,
  };
}

function Tile({ icon, label, value, detail }) {
  return (
    <div className="rounded-xl border border-line bg-canvas p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-2">{label}</span>
        <span className="text-primary">{icon}</span>
      </div>
      <p className="mt-2 text-xl font-bold text-ink">{value}</p>
      {detail && <p className="mt-0.5 text-xs text-ink-3">{detail}</p>}
    </div>
  );
}

/**
 * Patient-facing view of home/wearable metrics. Browsers cannot read Health
 * Connect, so the Android app syncs device data and this card adds a manual
 * fallback for sleep, weight and blood pressure.
 */
export default function HealthMetricsCard({
  initialMetrics = null,
  initialTrajectory = null,
  service = patientService,
}) {
  const { showToast } = useToast();
  const [metrics, setMetrics] = useState(initialMetrics);
  const [trajectory, setTrajectory] = useState(initialTrajectory);
  const [loading, setLoading] = useState(initialMetrics == null || initialTrajectory == null);
  const [error, setError] = useState(null);
  const [showEntry, setShowEntry] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextMetrics, nextTrajectory] = await Promise.all([
        service.getDeviceMetrics({ limit: 14 }),
        service.getDeviceMetricsTrajectory(),
      ]);
      setMetrics(nextMetrics ?? []);
      setTrajectory(nextTrajectory ?? null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [service]);

  useEffect(() => {
    if (initialMetrics != null && initialTrajectory != null) return;
    load();
  }, [load, initialMetrics, initialTrajectory]);

  const latest = metrics?.[0] ?? trajectory?.dailyMetrics?.[0] ?? null;
  const latestBp = trajectory?.latestBp
    ?? (latest?.blood_pressure_systolic != null && latest?.blood_pressure_diastolic != null
      ? { systolic: latest.blood_pressure_systolic, diastolic: latest.blood_pressure_diastolic }
      : null);
  const latestWeight = trajectory?.latestWeight ?? latest?.weight_kg ?? null;
  const steps = trajectory?.avgRecentSteps ?? latest?.steps ?? null;
  const restingHr = trajectory?.avgRestingHr ?? latest?.resting_heart_rate ?? null;
  const sleepHours = trajectory?.avgSleepHours
    ?? (latest?.sleep_minutes != null ? Math.round((latest.sleep_minutes / 60) * 10) / 10 : null);
  const hasData = Boolean(latest || trajectory?.hasData);
  const flags = trajectory?.flags ?? [];

  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  async function saveManual() {
    const built = buildManualMetric(form);
    if (built.error) {
      showToast(built.error, 'error');
      return;
    }
    setSaving(true);
    try {
      const existing = (metrics || []).find(
        (row) => (row.metric_date || row.metricDate) === built.metric.metricDate && row.source === 'manual'
      );
      await service.syncDeviceMetrics([mergeManualMetric(existing, built.metric)]);
      await load();
      setForm(EMPTY_FORM);
      setShowEntry(false);
      showToast('Home reading saved.');
    } catch (err) {
      showToast(err.message || 'Could not save your home reading.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-5" aria-label="Home health metrics">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Activity size={20} />
          </div>
          <div>
            <h2 className="font-bold text-ink">Physical activity & home readings</h2>
            <p className="text-sm text-ink-soft">
              Synced from your Android app. You can also add a home reading here.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          aria-label="Refresh home readings"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-ink-2 transition-colors hover:bg-canvas disabled:opacity-50"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {loading ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="h-24 animate-pulse rounded-xl bg-canvas" />
          <div className="h-24 animate-pulse rounded-xl bg-canvas" />
          <div className="h-24 animate-pulse rounded-xl bg-canvas" />
        </div>
      ) : error ? (
        <div className="mt-4 rounded-xl border border-line bg-canvas p-4">
          <p className="text-sm font-semibold text-ink">Could not load your home readings.</p>
          <p className="mt-1 text-sm text-ink-soft">{error.message}</p>
          <Button type="button" variant="secondary" className="mt-3 w-auto" onClick={load}>
            Try again
          </Button>
        </div>
      ) : !hasData ? (
        <div className="mt-4 rounded-xl border border-dashed border-line bg-canvas p-4">
          <p className="text-sm font-semibold text-ink">No home readings yet</p>
          <p className="mt-1 text-sm text-ink-soft">
            Your Android app can sync steps, resting pulse and sleep from Health Connect. You can also log sleep,
            weight or blood pressure below.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Tile
              icon={<Footprints size={18} />}
              label="Steps"
              value={steps != null ? Number(steps).toLocaleString() : '—'}
              detail={trajectory?.stepsTrendPercent != null ? `${trajectory.stepsTrendPercent > 0 ? '+' : ''}${trajectory.stepsTrendPercent}% vs prior week` : '7-day average'}
            />
            <Tile
              icon={<HeartPulse size={18} />}
              label="Resting pulse"
              value={restingHr != null ? `${restingHr} bpm` : '—'}
              detail={trajectory?.peakRestingHr != null ? `Peak ${trajectory.peakRestingHr} bpm` : 'Recent average'}
            />
            <Tile
              icon={<Moon size={18} />}
              label="Sleep"
              value={sleepHours != null ? `${sleepHours} hrs` : '—'}
              detail="Nightly average"
            />
          </div>

          {(latestBp || latestWeight != null) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {latestBp && (
                <span className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink-2">
                  Blood pressure: <strong className="text-ink">{latestBp.systolic}/{latestBp.diastolic} mmHg</strong>
                </span>
              )}
              {latestWeight != null && (
                <span className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink-2">
                  <Scale size={14} className="mr-1 inline" />
                  Weight: <strong className="text-ink">{latestWeight} kg</strong>
                </span>
              )}
            </div>
          )}

          {flags.length > 0 && (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Some recent changes may be worth mentioning at your next visit. Your clinician can review the details.
            </p>
          )}
        </>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-3">
          Home readings are observations. They flag changes for review and never diagnose.
        </p>
        <button
          type="button"
          onClick={() => setShowEntry((open) => !open)}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline"
        >
          <Plus size={15} />
          {showEntry ? 'Close entry' : 'Log today’s reading'}
        </button>
      </div>

      {showEntry && (
        <div className="mt-3 rounded-xl border border-line bg-canvas p-4">
          <h3 className="font-bold text-ink">Add a home reading</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <TextField label="Sleep (hours)" type="number" min="0" max="24" step="0.1" value={form.sleepHours} onChange={set('sleepHours')} />
            <TextField label="Weight (kg)" type="number" min="20" max="300" step="0.1" value={form.weightKg} onChange={set('weightKg')} />
            <TextField label="Systolic (mmHg)" type="number" min="50" max="260" value={form.systolic} onChange={set('systolic')} />
            <TextField label="Diastolic (mmHg)" type="number" min="30" max="180" value={form.diastolic} onChange={set('diastolic')} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" onClick={saveManual} isLoading={saving} className="w-auto">
              Save reading
            </Button>
            <Button type="button" variant="secondary" className="w-auto" onClick={() => { setForm(EMPTY_FORM); setShowEntry(false); }}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
