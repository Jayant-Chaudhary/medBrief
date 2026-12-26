import { AlertTriangle, PhoneCall } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

/**
 * Immediate emergency intercept warning screen.
 * Safety rule: Flags and prioritizes urgent symptoms; never states a diagnosis.
 */
export function EmergencyInterceptModal({ open, onClose, flaggedReasons = [], onAcknowledgeAndSave }) {
  return (
    <Modal open={open} onClose={onClose} title="Please contact your care team promptly">
      <div className="space-y-4">
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 p-4 flex items-start gap-3">
          <AlertTriangle className="text-rose-600 shrink-0 mt-0.5" size={22} />
          <div className="space-y-1.5 text-sm">
            <p className="font-bold text-rose-900 dark:text-rose-200">
              You reported a symptom that should be reviewed right away.
            </p>
            <p className="text-rose-800 dark:text-rose-300">
              This app cannot evaluate or diagnose symptoms. Please contact your obstetric clinic,
              maternity triage line, or local emergency services immediately.
            </p>
          </div>
        </div>

        {flaggedReasons.length > 0 && (
          <div className="rounded-xl bg-canvas p-3 border border-ink-soft/10">
            <p className="text-xs font-semibold text-ink-soft mb-1.5">Flagged items:</p>
            <ul className="list-disc list-inside text-sm text-ink space-y-1">
              {flaggedReasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-xl bg-primary-light/60 p-3 flex items-center gap-3 text-sm text-ink">
          <PhoneCall size={18} className="text-primary shrink-0" />
          <span>If you feel unsafe or symptoms are worsening, call emergency services now.</span>
        </div>

        <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Go back
          </Button>
          {onAcknowledgeAndSave && (
            <Button type="button" onClick={onAcknowledgeAndSave}>
              I understand — save & flag for my doctor
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
