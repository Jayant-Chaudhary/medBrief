import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mic,
  CheckCircle2,
  Radio,
  ShieldCheck,
  LogOut,
  ArrowLeft,
  Volume2,
} from 'lucide-react';
import {
  joinConsultSession,
  recordPatientConsent,
  performClockHandshake,
  setPatientReady,
  leaveConsultSession,
  connectConsultationSocket,
  getConsultationState,
} from '../../services/consultAudio/consultClient.service';
import { getApiBaseUrl } from '../../services/apiClient';
import { WebRecorder } from '../../services/consultAudio/webRecorder';
import { useToast } from '../../context/ToastContext';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

export default function PatientConsultAudioPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [stage, setStage] = useState('entry'); // entry | consent | mic_check | waiting | recording | ending | completed
  const [roomCode, setRoomCode] = useState('');
  const [sessionId, setSessionId] = useState(null);
  const [sessionToken, setSessionToken] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [loudnessDb, setLoudnessDb] = useState(-60);
  const [chunksUploaded, setChunksUploaded] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef(null);
  const socketRef = useRef(null);
  const timerRef = useRef(null);

  const cleanup = useCallback(() => {
    clearInterval(timerRef.current);
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    if (recorderRef.current) {
      recorderRef.current.cleanup?.();
      recorderRef.current = null;
    }
  }, []);

  useEffect(() => () => cleanup(), [cleanup]);

  const stopAndFinish = useCallback(async () => {
    setStage('ending');
    clearInterval(timerRef.current);
    try {
      if (recorderRef.current?.isRecording) {
        await recorderRef.current.stop();
      }
    } catch {
      // Best effort flush
    } finally {
      cleanup();
      setStage('completed');
    }
  }, [cleanup]);

  const startRecordingNow = useCallback(async () => {
    if (!recorderRef.current) return;
    try {
      setStage('recording');
      setElapsedSec(0);
      timerRef.current = setInterval(() => setElapsedSec((s) => s + 1), 1000);
      await recorderRef.current.start();
    } catch (err) {
      setError(err?.message || 'Could not start microphone recording.');
    }
  }, []);

  const handleJoin = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await joinConsultSession(roomCode);
      const id = res.sessionId || res.session_id || res.session?.id;
      const token = res.patientToken || res.token || res.sessionToken;
      if (!id || !token) {
        throw new Error('Could not obtain consultation session credentials.');
      }
      setSessionId(id);
      setSessionToken(token);
      setStage('consent');
    } catch (err) {
      setError(err?.message || 'Could not join consultation room.');
    } finally {
      setBusy(false);
    }
  };

  const handleConsent = async () => {
    setError('');
    setBusy(true);
    try {
      await recordPatientConsent({ sessionId, token: sessionToken });
      const recorder = new WebRecorder({
        sessionId,
        sessionToken,
        device: 'patient',
        apiBaseUrl: getApiBaseUrl(),
        onLoudness: (db) => setLoudnessDb(db),
        onChunkUploaded: () => setChunksUploaded((c) => c + 1),
        onError: (err) => setError(err?.message || 'Audio upload error'),
      });
      await recorder.initMicrophone();
      recorder.startMetering?.();
      recorderRef.current = recorder;
      setStage('mic_check');
    } catch (err) {
      setError(err?.message || 'Microphone access or consent failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReady = async () => {
    setError('');
    setBusy(true);
    try {
      const handshake = await performClockHandshake();
      await setPatientReady({
        sessionId,
        token: sessionToken,
        offsetMs: handshake.offset_ms,
        rttMs: handshake.rtt_ms,
        captureZeroDeviceMs: Date.now(),
      });

      const socket = connectConsultationSocket({
        sessionId,
        token: sessionToken,
        onEvent: (eventName, data) => {
          if (eventName === 'session_started' || data?.status === 'recording') {
            startRecordingNow();
          } else if (eventName === 'end_requested' || data?.status === 'completed') {
            stopAndFinish();
          }
        },
      });
      socketRef.current = socket;

      // Also check current state in case doctor already started
      const currentState = await getConsultationState({ sessionId, token: sessionToken }).catch(() => null);
      if (currentState?.session?.status === 'recording') {
        await startRecordingNow();
      } else {
        setStage('waiting');
      }
    } catch (err) {
      setError(err?.message || 'Could not signal readiness.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    setBusy(true);
    try {
      if (sessionId && sessionToken) {
        await leaveConsultSession({ sessionId, token: sessionToken }).catch(() => {});
      }
      cleanup();
      setStage('entry');
      setSessionId(null);
      setSessionToken(null);
      showToast('Left consultation room.');
    } finally {
      setBusy(false);
    }
  };

  const meterPercent = Math.max(0, Math.min(100, Math.round(((loudnessDb + 60) / 60) * 100)));

  return (
    <div className="py-6 max-w-xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </button>
        <Badge variant={stage === 'recording' ? 'warning' : 'primary'}>
          {stage === 'recording' ? 'Recording Live' : 'Consultation Audio'}
        </Badge>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 p-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {stage === 'entry' && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-primary-light text-primary flex items-center justify-center">
              <Mic size={22} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-ink">Join Consultation Visit</h1>
              <p className="text-sm text-ink-soft">Enter the 6-digit code shown on your doctor’s screen.</p>
            </div>
          </div>

          <form onSubmit={handleJoin} className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="w-full text-center tracking-[0.4em] text-2xl font-bold rounded-xl border border-ink-soft/20 bg-canvas py-3 text-ink focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <Button type="submit" loading={busy} disabled={roomCode.length !== 6} className="w-full">
              Join consultation room
            </Button>
          </form>
        </Card>
      )}

      {stage === 'consent' && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="text-primary" size={24} />
            <h1 className="text-xl font-bold text-ink">Recording Consent</h1>
          </div>
          <p className="text-sm text-ink-soft leading-relaxed">
            With your permission, your browser microphone will record audio during this visit so your
            doctor can draft clear post-visit notes and next steps. Audio is encrypted in transit and
            stored securely.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button variant="secondary" onClick={handleLeave} disabled={busy}>
              Decline & leave
            </Button>
            <Button onClick={handleConsent} loading={busy}>
              I agree & test microphone
            </Button>
          </div>
        </Card>
      )}

      {stage === 'mic_check' && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-3">
            <Volume2 className="text-primary" size={24} />
            <div>
              <h1 className="text-xl font-bold text-ink">Microphone Check</h1>
              <p className="text-sm text-ink-soft">Say a few words to confirm your mic is picking up sound.</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="w-full h-3 rounded-full bg-canvas overflow-hidden border border-ink-soft/15">
              <div
                className="h-full bg-primary transition-all duration-100"
                style={{ width: `${meterPercent}%` }}
              />
            </div>
            <p className="text-xs text-ink-soft text-right">{Math.round(loudnessDb)} dBFS</p>
          </div>

          <div className="flex justify-between gap-2">
            <Button variant="secondary" onClick={handleLeave} disabled={busy}>
              <LogOut size={15} className="mr-1" /> Leave
            </Button>
            <Button onClick={handleReady} loading={busy}>
              I’m ready for the visit
            </Button>
          </div>
        </Card>
      )}

      {stage === 'waiting' && (
        <Card className="p-6 text-center space-y-4">
          <Radio className="mx-auto text-primary animate-pulse" size={32} />
          <h1 className="text-xl font-bold text-ink">Waiting for your doctor to start</h1>
          <p className="text-sm text-ink-soft">
            Keep this tab open. Recording will begin automatically when your doctor starts the consultation.
          </p>
          <Button variant="secondary" onClick={handleLeave} disabled={busy}>
            <LogOut size={15} className="mr-1" /> Leave this room
          </Button>
        </Card>
      )}

      {stage === 'recording' && (
        <Card className="p-6 text-center space-y-4 border-primary/30">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
            <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
            Recording in progress
          </div>
          <p className="text-3xl font-bold text-ink tabular-nums">
            {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
            {String(elapsedSec % 60).padStart(2, '0')}
          </p>
          <p className="text-xs text-ink-soft">
            Audio chunks uploaded: <strong>{chunksUploaded}</strong>
          </p>
          <Button variant="secondary" onClick={stopAndFinish}>
            Stop recording on this device
          </Button>
        </Card>
      )}

      {stage === 'ending' && (
        <Card className="p-6 text-center space-y-3">
          <h1 className="text-lg font-bold text-ink">Uploading final audio…</h1>
          <p className="text-sm text-ink-soft">Please keep this tab open for a few seconds.</p>
        </Card>
      )}

      {stage === 'completed' && (
        <Card className="p-6 text-center space-y-4">
          <CheckCircle2 className="mx-auto text-primary" size={36} />
          <h1 className="text-xl font-bold text-ink">Consultation audio uploaded</h1>
          <p className="text-sm text-ink-soft">
            Your doctor can now review the visit summary and share your next steps.
          </p>
          <Button onClick={() => navigate('/')}>Return to Dashboard</Button>
        </Card>
      )}
    </div>
  );
}
