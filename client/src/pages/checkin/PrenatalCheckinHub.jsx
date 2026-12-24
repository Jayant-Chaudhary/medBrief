import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarCheck,
  Zap,
  AlertCircle,
  ClipboardList,
  Clock,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { checkinService } from '../../services/checkinService';
import { usePatientContext } from '../../context/PatientContext';
import { useToast } from '../../context/ToastContext';
import {
  QUICK_PULSE_DISCOMFORTS,
  computeGestationalWeek,
  shouldInterceptConcern,
} from '../../utils/prenatalQuestions';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmergencyInterceptModal } from '../../components/checkin/EmergencyInterceptModal';

export default function PrenatalCheckinHub() {
  const navigate = useNavigate();
  const { profile, activeAppointment } = usePatientContext();
  const { showToast } = useToast();

  const [status, setStatus] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [pulseOpen, setPulseOpen] = useState(false);
  const [concernOpen, setConcernOpen] = useState(false);
  const [emergencyState, setEmergencyState] = useState({ open: false, reasons: [], pendingSubmit: null });

  const gestationalWeek = computeGestationalWeek(profile?.due_date || profile?.dueDate);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [statusData, historyData] = await Promise.all([
        checkinService.getStatus().catch(() => null),
        checkinService.getHistory().catch(() => []),
      ]);
      setStatus(statusData);
      setHistory(Array.isArray(historyData) ? historyData : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="py-6 max-w-4xl mx-auto space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink">Prenatal Check-Ins</h1>
          <p className="text-sm text-ink-soft">
            {gestationalWeek
              ? `Week ${gestationalWeek} · Choose a weekly review, quick pulse, or log a concern anytime.`
              : 'Track how you are feeling between visits and flag anything urgent.'}
          </p>
        </div>
        {activeAppointment && (
          <Button variant="secondary" size="sm" onClick={() => navigate('/checkin/reports')}>
            <ClipboardList size={16} className="mr-1.5" />
            Pre-Visit Check-In
          </Button>
        )}
      </header>

      {/* 3-Tier Cadence Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        {/* Tier 1: Weekly Guided Review */}
        <Card className="p-5 flex flex-col justify-between space-y-4 border-primary/20">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-full bg-primary-light text-primary flex items-center justify-center">
              <CalendarCheck size={20} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-ink">Weekly Guided Review</h2>
              {status?.weeklyDue && <Badge variant="warning">Due</Badge>}
            </div>
            <p className="text-sm text-ink-soft">
              A structured 2-minute check across physical, emotional, and routine milestones for your week.
            </p>
          </div>
          <Button onClick={() => navigate('/checkin/weekly')} className="w-full">
            Start weekly review <ArrowRight size={15} className="ml-1" />
          </Button>
        </Card>

        {/* Tier 2: 30-Second Quick Pulse */}
        <Card className="p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center">
              <Zap size={20} />
            </div>
            <h2 className="font-bold text-ink">30-Second Quick Pulse</h2>
            <p className="text-sm text-ink-soft">
              Log your comfort rating (1–5) and any everyday discomforts in just a few taps.
            </p>
          </div>
          <Button variant="secondary" onClick={() => setPulseOpen(true)} className="w-full">
            Log quick pulse
          </Button>
        </Card>

        {/* Tier 3: 24/7 Ad-Hoc Concern Logger */}
        <Card className="p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center">
              <AlertCircle size={20} />
            </div>
            <h2 className="font-bold text-ink">24/7 Concern Logger</h2>
            <p className="text-sm text-ink-soft">
              Notice a new symptom or worry? Log it anytime so your care team can prioritize it.
            </p>
          </div>
          <Button variant="secondary" onClick={() => setConcernOpen(true)} className="w-full">
            Log a concern
          </Button>
        </Card>
      </div>

      {/* Recent Check-In History */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink">Recent Check-Ins</h2>
        {loading ? (
          <Skeleton className="h-32 w-full rounded-card" />
        ) : history.length === 0 ? (
          <Card className="p-6 text-center text-sm text-ink-soft">
            No check-ins recorded yet. Start with a Quick Pulse or Weekly Review above.
          </Card>
        ) : (
          <div className="space-y-2.5">
            {history.slice(0, 10).map((item) => (
              <Card key={item.id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {item.has_red_flag || item.hasRedFlag ? (
                    <AlertCircle size={18} className="text-rose-600 shrink-0" />
                  ) : (
                    <CheckCircle2 size={18} className="text-primary shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-ink capitalize">
                      {(item.session_type || item.sessionType || 'check-in').replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-ink-soft flex items-center gap-1">
                      <Clock size={12} />
                      {new Date(item.created_at || item.createdAt).toLocaleString()}
                      {item.gestational_week ? ` · Week ${item.gestational_week}` : ''}
                    </p>
                  </div>
                </div>
                {(item.has_red_flag || item.hasRedFlag) && (
                  <Badge variant="warning">Flagged for review</Badge>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      <QuickPulseModal
        open={pulseOpen}
        onClose={() => setPulseOpen(false)}
        gestationalWeek={gestationalWeek}
        onSaved={() => {
          setPulseOpen(false);
          loadData();
          showToast('Quick pulse saved.', 'success');
        }}
      />

      <AdHocConcernModal
        open={concernOpen}
        onClose={() => setConcernOpen(false)}
        gestationalWeek={gestationalWeek}
        onIntercept={({ reasons, submit }) => {
          setConcernOpen(false);
          setEmergencyState({ open: true, reasons, pendingSubmit: submit });
        }}
        onSaved={() => {
          setConcernOpen(false);
          loadData();
          showToast('Concern logged for your care team.', 'success');
        }}
      />

      <EmergencyInterceptModal
        open={emergencyState.open}
        onClose={() => setEmergencyState({ open: false, reasons: [], pendingSubmit: null })}
        flaggedReasons={emergencyState.reasons}
        onAcknowledgeAndSave={async () => {
          if (emergencyState.pendingSubmit) {
            try {
              await emergencyState.pendingSubmit();
              await loadData();
              showToast('Concern saved and flagged for your doctor.', 'info');
            } catch (err) {
              showToast(err?.message || 'Could not save concern.', 'error');
            }
          }
          setEmergencyState({ open: false, reasons: [], pendingSubmit: null });
        }}
      />
    </div>
  );
}

function QuickPulseModal({ open, onClose, gestationalWeek, onSaved }) {
  const { showToast } = useToast();
  const [rating, setRating] = useState(4);
  const [discomforts, setDiscomforts] = useState([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const toggleDiscomfort = (item) => {
    setDiscomforts((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await checkinService.submitQuickPulse({
        comfortRating: rating,
        discomforts,
        notes,
        gestationalWeek,
      });
      setDiscomforts([]);
      setNotes('');
      onSaved();
    } catch (err) {
      showToast(err?.message || 'Could not save quick pulse.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="30-Second Quick Pulse">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-ink mb-2">
            How comfortable are you feeling right now? ({rating}/5)
          </label>
          <div className="grid grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setRating(num)}
                className={`py-2.5 rounded-xl font-bold text-sm border transition-colors ${
                  rating === num
                    ? 'bg-primary text-white border-primary'
                    : 'bg-canvas text-ink border-ink-soft/20'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-xs text-ink-soft mt-1">
            <span>Uncomfortable</span>
            <span>Feeling great</span>
          </div>
        </div>

        <div>
          <span className="block text-sm font-medium text-ink mb-2">
            Any discomforts today? (optional)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PULSE_DISCOMFORTS.map((item) => {
              const active = discomforts.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleDiscomfort(item)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                    active
                      ? 'bg-primary text-white'
                      : 'bg-canvas border border-ink-soft/20 text-ink-soft'
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-1">Notes (optional)</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything brief you want to remember…"
            className="w-full rounded-lg border border-ink-soft/20 bg-canvas p-2.5 text-sm text-ink"
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Save quick pulse
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AdHocConcernModal({ open, onClose, gestationalWeek, onIntercept, onSaved }) {
  const { showToast } = useToast();
  const [category, setCategory] = useState('physical');
  const [severity, setSeverity] = useState('mild');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const submitPayload = async () => {
    await checkinService.submitAdHocConcern({
      category,
      severity,
      description,
      gestationalWeek,
    });
    setDescription('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (description.trim().length < 2) return;

    if (shouldInterceptConcern({ severity, description })) {
      onIntercept({
        reasons: [`${severity.toUpperCase()} concern: ${description.trim()}`],
        submit: submitPayload,
      });
      return;
    }

    setSaving(true);
    try {
      await submitPayload();
      onSaved();
    } catch (err) {
      showToast(err?.message || 'Could not log concern.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Log a 24/7 Concern">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-ink mb-1">Area</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
            >
              <option value="physical">Physical</option>
              <option value="mental">Emotional / Mental</option>
              <option value="medical">Medication / Routine</option>
              <option value="concern">General Question</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-ink mb-1">Intensity</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
            >
              <option value="mild">Mild</option>
              <option value="moderate">Moderate</option>
              <option value="severe">Severe / Urgent</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-1">What are you experiencing?</label>
          <textarea
            required
            minLength={2}
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe when it started and how it feels…"
            className="w-full rounded-lg border border-ink-soft/20 bg-canvas p-3 text-sm text-ink"
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={description.trim().length < 2}>
            Log concern
          </Button>
        </div>
      </form>
    </Modal>
  );
}
