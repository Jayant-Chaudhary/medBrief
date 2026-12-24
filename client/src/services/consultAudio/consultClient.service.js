/**
 * Client Service for Consultation Audio Flow & Real-Time Socket.IO.
 *
 * Manages:
 * - Session creation, consent, clock handshake, and readiness
 * - Start/End consultation controls
 * - Socket.IO push event handling (control room)
 */

import { io } from 'socket.io-client';
import { request, getApiBaseUrl } from '../apiClient.js';

const BASE_URL = getApiBaseUrl();

/**
 * Creates a consultation audio session for an appointment.
 * When forceNew is true, creates a brand new session, allowing the doctor to re-record.
 */
export async function createConsultSession(appointmentId, { patientRequired = false, forceNew = false } = {}) {
  return request('/api/consults', {
    method: 'POST',
    body: {
      appointmentId,
      appointment_id: appointmentId,
      patientRequired,
      patient_required: patientRequired,
      forceNew,
      force_new: forceNew,
    },
  });
}

/**
 * Doctor refreshes room code for an open consultation session.
 */
export async function refreshConsultRoomCode({ sessionId, token } = {}) {
  if (!sessionId) {
    throw new Error('Valid sessionId is required to refresh room code');
  }

  if (token) {
    const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/refresh-code`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to refresh room code (${res.status})`);
    }

    return res.json();
  }

  return request(`/api/consults/${sessionId}/refresh-code`, { method: 'POST' });
}

function assertValidSession(sessionId, token) {
  if (!sessionId || sessionId === 'undefined') {
    throw new Error('Valid sessionId is required for consultation audio actions');
  }
  if (!token || token === 'undefined') {
    throw new Error('Valid session token is required for consultation audio actions');
  }
}

/**
 * Patient joins a consultation session using the 6-digit room code.
 */
export async function joinConsultSession(roomCode) {
  const code = String(roomCode || '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw new Error('Enter the 6-digit room code from your doctor.');
  }
  return request('/api/consults/join', {
    method: 'POST',
    body: { roomCode: code, room_code: code },
  });
}

/**
 * Records patient consent for the consultation.
 */
export async function recordPatientConsent({ sessionId, token, consentVersion = 'v1.0' }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/consent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      role: 'patient',
      consent_text_version: consentVersion,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to record consent (${res.status})`);
  }

  return res.json();
}

/**
 * Signals patient device readiness after mic check and clock handshake.
 */
export async function setPatientReady({ sessionId, token, offsetMs, rttMs, captureZeroDeviceMs }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/devices/patient/ready`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      offset_ms: offsetMs,
      rtt_ms: rttMs,
      capture_zero_device_ms: captureZeroDeviceMs,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to set ready state (${res.status})`);
  }

  return res.json();
}

/**
 * Patient leaves an open consultation room.
 */
export async function leaveConsultSession({ sessionId, token }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/leave`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to leave room (${res.status})`);
  }

  return res.json();
}

/**
 * Records doctor consent for the consultation.
 */
export async function recordDoctorConsent({ sessionId, token, consentVersion = 'v1.0' }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/consent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      role: 'doctor',
      consent_text_version: consentVersion,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to record consent (${res.status})`);
  }

  return res.json();
}

/**
 * Executes a 5-round clock synchronization handshake against /api/time.
 * Keeps the round with the smallest round-trip time (RTT).
 *
 * @returns {Promise<{offset_ms: number, rtt_ms: number}>}
 */
export async function performClockHandshake(rounds = 5) {
  let best = null;

  for (let i = 0; i < rounds; i++) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${BASE_URL}/api/time`);
      const t3 = Date.now();
      const rtt = Math.max(0, t3 - t0);

      if (res.ok) {
        const data = await res.json();
        const serverTime = Number(data.server_time_ms || data.serverTimeMs);
        const estimatedLocalTime = t0 + Math.round(rtt / 2);
        const offset = serverTime - estimatedLocalTime;

        if (!best || rtt < best.rtt_ms) {
          best = { offset_ms: offset, rtt_ms: rtt };
        }
      }
    } catch (e) {
      // Continue to next round
    }

    if (i < rounds - 1) {
      await new Promise((r) => setTimeout(r, 40));
    }
  }

  return best || { offset_ms: 0, rtt_ms: 0 };
}

/**
 * Signals doctor device readiness after mic check and clock handshake.
 */
export async function setDoctorReady({ sessionId, token, offsetMs, rttMs, captureZeroDeviceMs }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/devices/doctor/ready`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      offset_ms: offsetMs,
      rtt_ms: rttMs,
      capture_zero_device_ms: captureZeroDeviceMs,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to set ready state (${res.status})`);
  }

  return res.json();
}

/**
 * Starts recording consultation.
 */
export async function startConsultation({ sessionId, token }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to start consultation (${res.status})`);
  }

  return res.json();
}

/**
 * Requests end of consultation.
 */
export async function endConsultation({ sessionId, token }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/end`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to end consultation (${res.status})`);
  }

  return res.json();
}

/**
 * Connects to the Socket.IO server and joins the consultation control room.
 *
 * @param {Object} params
 * @param {string} params.sessionId
 * @param {string} params.token
 * @param {Function} params.onEvent - (eventName, data) => void
 * @returns {Socket}
 */
export function connectConsultationSocket({ sessionId, token, onEvent }) {
  const socket = io(BASE_URL, {
    transports: ['websocket', 'polling'],
  });

  socket.on('connect', () => {
    socket.emit('join_control_room', { sessionId, token });
  });

  const forward = (name) => {
    socket.on(name, (data) => onEvent(name, data));
  };

  forward('device_joined');
  forward('device_ready');
  forward('device_left');
  forward('session_started');
  forward('end_requested');
  forward('status');

  return socket;
}

/**
 * Fetches current consultation session state, device statuses, and consents.
 */
export async function getConsultationState({ sessionId, token }) {
  assertValidSession(sessionId, token);
  const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/state`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to fetch session state (${res.status})`);
  }

  return res.json();
}

/**
 * Fetches merged consultation transcript segments.
 */
export async function getConsultationTranscript({ sessionId, token } = {}) {
  if (!sessionId) {
    throw new Error('Valid sessionId is required to fetch transcript');
  }

  if (token) {
    const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/transcript`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to fetch transcript (${res.status})`);
    }

    return res.json();
  }

  // Fall back to authenticated clinician request
  return request(`/api/consults/${sessionId}/transcript`);
}

/**
 * Fetches latest consultation session for an appointment.
 */
export async function getSessionByAppointment(appointmentId) {
  if (!appointmentId) return null;
  const res = await request(`/api/consults/by-appointment/${appointmentId}`);
  // The server wraps the session as { ok, session }; session is null when none exists yet.
  return res && 'session' in res ? res.session : res;
}

/**
 * Tests speech-to-text pipeline by sending a test audio blob.
 */
export async function testSpeechToText({ audioBlob, sessionId, token }) {
  if (!audioBlob) {
    throw new Error('Audio sample is required to test STT');
  }

  const endpoint = sessionId
    ? `${BASE_URL}/api/consults/${sessionId}/test-stt`
    : `${BASE_URL}/api/consults/test-stt`;

  const headers = {
    'Content-Type': audioBlob.type || 'audio/webm',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: audioBlob,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Speech-to-text test failed (${res.status})`);
  }

  return res.json();
}

/**
 * Fetches the clinical notes draft generated for a consultation session.
 */
export async function getConsultationDraft({ sessionId, token } = {}) {
  if (!sessionId) {
    throw new Error('Valid sessionId is required to fetch draft');
  }

  if (token) {
    const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/draft`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to fetch draft (${res.status})`);
    }
    return res.json();
  }

  return request(`/api/consults/${sessionId}/draft`);
}

/**
 * Doctor reviews and approves or rejects the AI clinical draft.
 * Approving commits the formatted notes directly to consultation_notes.
 */
export async function reviewConsultationDraft({
  sessionId,
  draftId = null,
  token,
  action = 'approve',
  editedDoctorNotes = null,
  rejectionReason = null,
} = {}) {
  if (!sessionId) {
    throw new Error('Valid sessionId is required to review draft');
  }

  const payload = {
    draft_id: draftId,
    action,
    edited_doctor_notes: editedDoctorNotes,
    rejection_reason: rejectionReason,
  };

  if (token) {
    const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/draft/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to review draft (${res.status})`);
    }
    return res.json();
  }

  return request(`/api/consults/${sessionId}/draft/review`, {
    method: 'POST',
    body: payload,
  });
}

/**
 * Explicitly triggers or regenerates a draft using the configured provider.
 */
export async function generateConsultationDraft({ sessionId, token, provider = null } = {}) {
  if (!sessionId) {
    throw new Error('Valid sessionId is required to generate draft');
  }

  const payload = { provider };

  if (token) {
    const res = await fetch(`${BASE_URL}/api/consults/${sessionId}/draft/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to generate draft (${res.status})`);
    }
    return res.json();
  }

  return request(`/api/consults/${sessionId}/draft/generate`, {
    method: 'POST',
    body: payload,
  });
}


