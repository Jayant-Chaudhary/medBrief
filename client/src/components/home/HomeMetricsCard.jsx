import { useState, useEffect, useCallback } from 'react';
import { HeartPulse, Footprints, Moon, Scale, Plus } from 'lucide-react';
import { request } from '../../services/apiClient';
import { useToast } from '../../context/ToastContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

export default function HomeMetricsCard() {
  const { showToast } = useToast();
  const [metrics, setMetrics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [sleepHours, setSleepHours] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [bpSys, setBpSys] = useState('');
  const [bpDia, setBpDia] = useState('');
  const [saving, setSaving] = useState(false);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const data = await request('/api/checkin/device-metrics');
      setMetrics(Array.isArray(data) ? data : data?.metrics || []);
    } catch {
      setMetrics([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  const latest = metrics[0] || null;

  const handleSaveManual = async (e) => {
    e.preventDefault();
    const today = new Date().toISOString().slice(0, 10);
    const payload = {
      metricDate: today,
      source: 'manual',
      ...(sleepHours ? { sleepMinutes: Math.round(Number(sleepHours) * 60) } : {}),
      ...(weightKg ? { weightKg: Number(weightKg) } : {}),
      ...(bpSys ? { bloodPressureSystolic: Math.round(Number(bpSys)) } : {}),
      ...(bpDia ? { bloodPressureDiastolic: Math.round(Number(bpDia)) } : {}),
    };

    if (
      !payload.sleepMinutes &&
      !payload.weightKg &&
      !payload.bloodPressureSystolic &&
      !payload.bloodPressureDiastolic
    ) {
      showToast('Enter at least one measurement to save.', 'info');
      return;
    }

    setSaving(true);
    try {
      await request('/api/checkin/device-metrics/sync', {
        method: 'POST',
        body: { metrics: [payload] },
      });
      showToast('Home metrics saved.', 'success');
      setModalOpen(false);
      setSleepHours('');
      setWeightKg('');
      setBpSys('');
      setBpDia('');
      await loadMetrics();
    } catch (err) {
      showToast(err?.message || 'Could not save home metrics.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="font-bold text-ink text-lg">Wearable & Home Metrics</h3>
          <p className="text-xs text-ink-soft">
            Synced from Android Health Connect or logged manually from home.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setModalOpen(true)}>
          <Plus size={15} className="mr-1" /> Log home metrics
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-ink-soft">Loading recent metrics…</p>
      ) : !latest ? (
        <p className="text-sm text-ink-soft bg-canvas rounded-xl p-4">
          No synced wearable metrics yet. You can log blood pressure, weight, or sleep manually anytime.
        </p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <MetricTile
            icon={Footprints}
            label="Steps"
            value={latest.steps != null ? latest.steps.toLocaleString() : '—'}
          />
          <MetricTile
            icon={Moon}
            label="Sleep"
            value={
              latest.sleep_minutes != null
                ? `${(latest.sleep_minutes / 60).toFixed(1)} hrs`
                : '—'
            }
          />
          <MetricTile
            icon={HeartPulse}
            label="Blood Pressure"
            value={
              latest.blood_pressure_systolic && latest.blood_pressure_diastolic
                ? `${latest.blood_pressure_systolic}/${latest.blood_pressure_diastolic}`
                : '—'
            }
          />
          <MetricTile
            icon={Scale}
            label="Weight"
            value={latest.weight_kg != null ? `${Number(latest.weight_kg).toFixed(1)} kg` : '—'}
          />
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Log Home Metrics">
        <form onSubmit={handleSaveManual} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Systolic BP (mmHg)</label>
              <input
                type="number"
                min={50}
                max={260}
                value={bpSys}
                onChange={(e) => setBpSys(e.target.value)}
                placeholder="120"
                className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Diastolic BP (mmHg)</label>
              <input
                type="number"
                min={30}
                max={180}
                value={bpDia}
                onChange={(e) => setBpDia(e.target.value)}
                placeholder="80"
                className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Weight (kg)</label>
              <input
                type="number"
                step="0.1"
                min={20}
                max={300}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="65.0"
                className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1">Sleep (hours)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={24}
                value={sleepHours}
                onChange={(e) => setSleepHours(e.target.value)}
                placeholder="7.5"
                className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save metrics
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}

function MetricTile({ icon: Icon, label, value }) {
  return (
    <div className="rounded-xl bg-canvas p-3 border border-ink-soft/10 space-y-1">
      <div className="flex items-center gap-1.5 text-xs text-ink-soft">
        <Icon size={14} className="text-primary" />
        <span>{label}</span>
      </div>
      <p className="text-base font-bold text-ink">{value}</p>
    </div>
  );
}
