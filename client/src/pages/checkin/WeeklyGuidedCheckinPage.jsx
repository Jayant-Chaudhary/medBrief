import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { checkinService } from '../../services/checkinService';
import { usePatientContext } from '../../context/PatientContext';
import { useToast } from '../../context/ToastContext';
import {
  getQuestionsForWeek,
  isRedFlagAnswer,
  computeGestationalWeek,
} from '../../utils/prenatalQuestions';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { EmergencyInterceptModal } from '../../components/checkin/EmergencyInterceptModal';

export default function WeeklyGuidedCheckinPage() {
  const navigate = useNavigate();
  const { profile, activeAppointment } = usePatientContext();
  const { showToast } = useToast();

  const gestationalWeek = computeGestationalWeek(profile?.due_date || profile?.dueDate);
  const questions = useMemo(() => getQuestionsForWeek(gestationalWeek), [gestationalWeek]);

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [saving, setSaving] = useState(false);
  const [interceptOpen, setInterceptOpen] = useState(false);
  const [flaggedReasons, setFlaggedReasons] = useState([]);

  const current = questions[step];
  const progress = Math.round(((step + 1) / Math.max(1, questions.length)) * 100);

  const setAnswer = (q, value) => {
    setAnswers((prev) => ({ ...prev, [q.key]: value }));
    if (q.answerType === 'boolean' && isRedFlagAnswer(q, value)) {
      setFlaggedReasons((prev) => (prev.includes(q.title) ? prev : [...prev, q.title]));
      setInterceptOpen(true);
    }
  };

  const buildPayloadAnswers = () =>
    questions
      .filter((q) => answers[q.key] !== undefined && answers[q.key] !== '')
      .map((q) => {
        const val = answers[q.key];
        if (q.answerType === 'boolean') {
          return {
            category: q.dimension,
            questionKey: q.key,
            questionText: q.prompt,
            answerType: 'boolean',
            boolValue: Boolean(val),
            isRedFlag: isRedFlagAnswer(q, val),
          };
        }
        if (q.answerType === 'scale') {
          return {
            category: q.dimension,
            questionKey: q.key,
            questionText: q.prompt,
            answerType: 'scale',
            scaleValue: Number(val),
            isRedFlag: false,
          };
        }
        return {
          category: q.dimension,
          questionKey: q.key,
          questionText: q.prompt,
          answerType: 'text',
          textValue: String(val).trim(),
          isRedFlag: false,
        };
      });

  const handleSubmit = async () => {
    const payloadAnswers = buildPayloadAnswers();
    if (payloadAnswers.length === 0) {
      showToast('Please answer at least one question before submitting.', 'info');
      return;
    }
    setSaving(true);
    try {
      await checkinService.submitSession({
        appointmentId: activeAppointment?.id ?? null,
        sessionType: 'routine_weekly',
        gestationalWeek,
        answers: payloadAnswers,
      });
      showToast('Weekly guided review saved.', 'success');
      navigate('/checkin');
    } catch (err) {
      showToast(err?.message || 'Could not submit weekly review.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!current) return null;

  const val = answers[current.key];

  return (
    <div className="py-6 max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/checkin')}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft size={16} /> Back to Check-Ins
        </button>
        <Badge variant="primary">
          Question {step + 1} of {questions.length}
        </Badge>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 rounded-full bg-raised overflow-hidden border border-ink-soft/10">
        <div
          className="h-full bg-primary transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      <Card className="p-6 space-y-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-primary">
            {current.dimension}
          </span>
          <h1 className="text-xl font-bold text-ink mt-1">{current.title}</h1>
          <p className="text-base text-ink-soft mt-2 leading-relaxed">{current.prompt}</p>
        </div>

        {current.answerType === 'boolean' && (
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Yes', value: true },
              { label: 'No', value: false },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setAnswer(current, opt.value)}
                className={`py-3.5 rounded-xl font-bold text-sm border transition-colors ${
                  val === opt.value
                    ? 'bg-primary text-white border-primary'
                    : 'bg-canvas text-ink border-ink-soft/20 hover:border-primary/40'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {current.answerType === 'scale' && (
          <div className="space-y-2">
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setAnswer(current, num)}
                  className={`py-3 rounded-xl font-bold text-sm border transition-colors ${
                    val === num
                      ? 'bg-primary text-white border-primary'
                      : 'bg-canvas text-ink border-ink-soft/20'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-xs text-ink-soft">
              <span>{current.scaleMinLabel}</span>
              <span>{current.scaleMaxLabel}</span>
            </div>
          </div>
        )}

        {current.answerType === 'text' && (
          <textarea
            rows={4}
            value={val || ''}
            onChange={(e) => setAnswer(current, e.target.value)}
            placeholder="Write anything you would like to bring up with your doctor…"
            className="w-full rounded-xl border border-ink-soft/20 bg-canvas p-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-primary"
          />
        )}

        <div className="flex items-center justify-between pt-3 border-t border-ink-soft/10">
          <Button
            type="button"
            variant="secondary"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Previous
          </Button>

          {step < questions.length - 1 ? (
            <Button type="button" onClick={() => setStep((s) => s + 1)}>
              Next <ArrowRight size={15} className="ml-1" />
            </Button>
          ) : (
            <Button type="button" loading={saving} onClick={handleSubmit}>
              <CheckCircle2 size={16} className="mr-1.5" /> Submit weekly review
            </Button>
          )}
        </div>
      </Card>

      <EmergencyInterceptModal
        open={interceptOpen}
        onClose={() => setInterceptOpen(false)}
        flaggedReasons={flaggedReasons}
        onAcknowledgeAndSave={() => setInterceptOpen(false)}
      />
    </div>
  );
}
