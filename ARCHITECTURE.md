# Health-On (MedBrief) — Architecture Guide (Plain English)

This guide explains how **Health-On (MedBrief)** works under the hood without assuming you already know every tool in the stack.

---

## 1. The Big Picture

Health-On has **3 main pieces** you run every day, plus **optional helper services** you can turn on as needed:

```mermaid
flowchart TD
    subgraph Apps["1. Apps People Use"]
        Web["Doctor Web App (client/)\nReact + Vite • Port 5173"]
        Mobile["Patient Android App (mobile/)\nFlutter • Optional"]
    end

    subgraph Server["2. Single Node.js Backend (server/ • Port 4000)"]
        API["Express REST API + Socket.IO\n(handles auth checks, uploads, encryption)"]
        AudioOrch["Consultation Audio Orchestrator\n(merges doctor + patient recordings)"]
        Checkin["Prenatal Check-in Engine\n(rule-based fallback or Gemini;\nno Ollama support yet)"]
        Assistant["In-App Assistant (Optional)\n(Ollama gemma4:e4b or Gemini)"]
        CommSup["Community Supervisor (In-Process)\nIdentity: 127.0.0.1:4101\nSafety: 127.0.0.1:4102\nBackground Sweeper"]
    end

    subgraph Helpers["3. Optional Local Helper Services"]
        OCR["PaddleOCR Service (Docker • Port 8000)\nFastAPI + pdfplumber + PP-OCRv6"]
        Whisper["Whisper STT (Port 8001)\nFaster-Whisper (CPU or CUDA GPU)"]
        Ollama["Ollama (Port 11434)\nqwen3:8b & gemma4:e4b"]
        Redis["Redis Cache (Port 6379)\nTemporary audio speed buffer"]
    end

    subgraph Data["4. Your Own Supabase Project"]
        DB[("PostgreSQL Database\n(Row-Level Security enabled)")]
        Storage[("Private Storage Buckets\nlab-reports • prescriptions • consult-audio")]
        Auth["Supabase Auth\n(JWT login & session refresh)"]
    end

    Web <-->|HTTPS REST + Socket.IO| API
    Mobile <-->|HTTPS REST + Audio Chunks| API

    API --> AudioOrch
    API --> Checkin
    API --> Assistant
    API --> CommSup

    API <-->|POST /document/process| OCR
    AudioOrch <-->|POST /transcribe| Whisper
    AudioOrch <-->|Optional cache| Redis
    API <-->|Local LLM inference| Ollama
    CommSup <-->|Local moderation or bypass| Ollama

    API <-->|Service role + RLS checks| DB
    API <-->|Encrypted blobs| Storage
    Web & Mobile <-->|Login / tokens| Auth
```

### Quick Jargon Decoder (for Beginners)
- **REST API / Express (`server/`):** The "middleman" server that checks who you are, runs business rules, encrypts files, and reads/writes Supabase.
- **Socket.IO:** Sends live updates **from server to browser/phone only** (for example, "recording started" or "draft is ready"). Every actual action (saving, uploading, ending a visit) is a normal HTTP request so nothing breaks if the socket drops.
- **RLS (Row-Level Security):** Rules inside PostgreSQL that make sure a patient can only see their own data and a doctor can only see their own patients.
- **OCR (Optical Character Recognition):** Turning pictures or scanned PDFs of lab reports into readable text and numbers.
- **STT (Speech-to-Text):** Turning recorded voice audio into written text.
- **Envelope Encryption:** Locking each file with its own random AES-256-GCM key, then locking *that* key with a server RSA-4096 keypair before saving the file to Supabase Storage.
- **Loopback (`127.0.0.1`):** A private network address only reachable from the same computer—never exposed to the internet.

---

## 2. Why Everything Runs in a Single Node.js Process

Older versions of this repo documented running the Community feature as **4 separate Node processes/terminals** (API + Identity + Safety + Jobs worker).

In the current version, **`server/src/app.js`** uses **`server/src/community/communitySupervisor.js`** to run everything inside **one Node.js process** (`COMMUNITY_AUTO_START_SERVICES=true` by default):
- Main public API on port `4000`
- Internal Identity listener on `127.0.0.1:4101` (translates a Supabase user ID into an anonymous community proof)
- Internal Safety listener on `127.0.0.1:4102` (redacts contact info and screens posts before saving)
- Periodic background sweeper (publishes delayed posts and sends optional notifications)

**Even in single-Node mode**, Community keeps strict database isolation:
- `server/src/community/database.js` calls the installed `psql` CLI using 3–4 **least-privilege Postgres login roles** (`medbrief_api_login`, `medbrief_identity_login`, `medbrief_safety_login`, and optional `medbrief_jobs_login`) created from `supabase/community_roles_setup.sql`.
- Before every query, it checks that `log_statement = 'none'` and `log_min_error_statement = 'panic'` so anonymous post text never ends up in database logs.
- In local development, startup scripts (`start-all.*`) pass **`COMMUNITY_LLM_BYPASS=true`**, which skips the AI model while keeping regex contact removal and keyword safety rules active.

---

## 3. How the Main Workflows Work

### 3.1 Lab Report Upload & OCR Pipeline

```mermaid
flowchart LR
    Upload["User uploads PDF / JPG / PNG"] --> API["Express API\n(POST /api/lab-reports/upload)"]
    API --> Encrypt["Encrypt & save to private\n`lab-reports` bucket"]
    API --> OCR["PaddleOCRFastAPI (:8000)\n/document/process"]
    OCR --> Digital{"Digital PDF?"}
    Digital -->|Yes| PDF["pdfplumber / PyMuPDF\n(fast text & table extraction)"]
    Digital -->|No / Scanned| Paddle["PaddleOCR 3.7\nPP-OCRv6_small_det + _rec\n(+ PP-LCNet_x1_0_doc_ori)"]
    PDF & Paddle --> Std["Standardize test names\n(e.g. Hb -> hemoglobin)"]
    Std --> Flag["Low confidence or unmatched?\nFlag `needs_review` for doctor"]
```

- If a report's printed name doesn't match the patient's account name (or can't be read on a scan), the API stops with `409` and asks the uploader to confirm before saving.
- If the OCR service is offline, the file is still safely stored with `ocr_status = failed` so a doctor can review it manually.

### 3.2 Dual-Device Consultation Audio & Draft Notes

```mermaid
sequenceDiagram
    actor Doctor as Doctor (Web)
    actor Patient as Patient (Android)
    participant API as Node API (:4000)
    participant Store as Supabase Storage (consult-audio)
    participant STT as Whisper (:8001) / Sarvam
    participant LLM as Ollama (qwen3:8b) / Gemini

    Doctor->>API: Create consult room (gets 6-digit code)
    Patient->>API: Join room with code
    Doctor->>API: Start recording
    par Both devices upload 15-25s chunks
        Doctor->>API: POST audio chunk (retriable / idempotent)
        Patient->>API: POST audio chunk (retriable / idempotent)
    end
    API->>Store: Encrypt & store chunks (never on local disk)
    Doctor->>API: End consultation
    API->>STT: Transcribe chunks (default: local Whisper)
    API->>API: Merge timelines, remove duplicates & crosstalk
    API->>LLM: Draft structured notes (default: Ollama qwen3:8b)
    API-->>Doctor: Show editable draft for review & approval
```

### 3.3 Prenatal Check-In & Pre-Visit Brief

1. Patient submits a check-in (weekly milestone review, 30-second quick pulse, or ad-hoc concern) from the app.
2. Emergency keywords immediately trigger a safety screen telling the patient to contact emergency care / clinic support.
3. Before the next visit, the backend summarizes the interval into a short brief (Red / Amber / Green priority flag).
4. **AI provider note:** `server/src/services/checkinAi.service.js` currently supports **Gemini (`gemini-flash-lite-latest`) + deterministic rule-based fallback only**. **Ollama/local LLM is not wired for check-in briefs yet.** When `GEMINI_API_KEY` is not set, the rule-based fallback runs automatically.

---

## 4. AI & Speech-to-Text Providers (Local-First)

| Subsystem | Config File | Default (Local) | Optional Cloud Switch |
|---|---|---|---|
| **Consultation STT** | `server/src/config/consultAudio.config.js` | `local` (Whisper `:8001`) | `sarvam` or `fake` |
| **Notes Drafting** | `server/src/config/consultAudio.config.js` | `local` (Ollama `qwen3:8b`) | `gemini` (`gemini-flash-lite-latest`) or `fake` |
| **Patient Similarity** | `server/src/config/patientSimilarity.config.js` | `local` (Ollama `qwen3:8b`) | `gemini` (`gemini-flash-lite-latest`) or `fake` |
| **In-App Assistant** | `server/src/config/assistant.config.js` | `ollama` (`gemma4:e4b`) | `gemini` (`gemini-flash-lite-latest`) or `fake` |
| **Community Moderation** | `server/src/config/community.config.js` | `ollama` (`COMMUNITY_LLM_BYPASS=true` in dev scripts) | `gemini` (`gemini-flash-lite-latest`) |
| **Prenatal Check-In Brief** | `server/src/config/checkin.config.js` | Rule-based fallback (**no Ollama yet**) | `GEMINI_API_KEY` (`gemini-flash-lite-latest`) |

All tunable numbers (chunk durations, thresholds, timeouts, concurrency) live in `server/src/config/*.config.js` rather than hardcoded inside route/service code.

---

## 5. Supabase Database & Storage Overview

### Schemas
- **`public`** — core care tables: `profiles`, `clinician_details`, `patient_details`, `appointments`, `appointment_invites`, `lab_reports`, `lab_report_metrics`, `appointment_lab_reports`, `metric_dictionary`, `vitals_logs`, `patient_device_metrics`, `patient_checkin_sessions`, `visit_ai_summaries`, `consult_sessions`, `audio_chunks`, `segments`, `transcription_jobs`, `consult_drafts`, `prescriptions`, `medication_*`, `pregnancy_*`, and checklists/templates.
- **`community`** — public anonymous posts, comments, tags, and member handles.
- **`community_private`** — moderation queue, screening results, care threads, jobs, consent records, and rules settings.
- **`identity_private`** — isolated mapping between Supabase Auth user IDs and anonymous community IDs (inaccessible to normal API/clinician roles).

### Storage Buckets (All Private)
| Bucket | Contents | Created by |
|---|---|---|
| `lab-reports` | Encrypted patient lab PDFs and photos | `20260924000000_reports_sharing_and_profiles.sql` |
| `prescriptions` | Encrypted prescription uploads | `20260924000000_reports_sharing_and_profiles.sql` |
| `consult-audio` | Encrypted consultation audio chunks | `20261105000000_oss_storage_and_rls_fixes.sql` |

---

## 6. Security & Privacy Layers

1. **Row-Level Security (RLS):** Enabled across `public`, `community`, `community_private`, and `identity_private` tables (including `public.appointment_lab_reports` in `20261105000000_oss_storage_and_rls_fixes.sql`).
2. **Envelope Encryption:** Every uploaded lab report, prescription, and audio chunk is encrypted with **AES-256-GCM** using a per-file key wrapped by the server's **RSA-4096** keypair (`STORAGE_ENCRYPTION_RSA_PUBLIC_KEY` / `PRIVATE_KEY`).
3. **HMAC-Signed Proxy URLs:** Private files are never given public URLs. The backend generates short-lived signed links pointing to `/api/storage/file`, verifies the signature, decrypts in memory, and streams bytes to authorized callers.
4. **Zero-PHI Logging:** Server logs record IDs, counts, timings, and status codes only—never names, audio, transcript text, or medical values.
5. **No Firebase Keys in Repo:** Android Firebase config (`google-services.json`) is excluded from Git; push notifications are optional.
6. **Never Diagnoses:** Prompts and UI copy enforce flagging and prioritization only, leaving all clinical decisions to human doctors.
