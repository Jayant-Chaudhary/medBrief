# Health-On (MedBrief) — Beginner-Friendly Setup Guide

Welcome! This guide explains how to set up **Health-On (MedBrief)** on your own computer using **your own free Supabase project**—in plain, simple language.

You do **not** have to install everything on day one. Follow **Part 1** to get the basic app running in minutes, then pick only the extra parts you actually want to use from **Part 3**.

---

## Table of Contents

- [Before You Begin: What Parts Exist?](#before-you-begin-what-parts-exist)
- [Part 1: Minimal Setup (Start Here — ~10 Minutes)](#part-1-minimal-setup-start-here--10-minutes)
- [Part 2: Full Supabase Setup Guide](#part-2-full-supabase-setup-guide)
- [Part 3: Independent Module Guides (Install Only What You Need)](#part-3-independent-module-guides-install-only-what-you-need)
  - [3A. Lab Report OCR (PaddleOCR via Docker — Recommended)](#3a-lab-report-ocr-paddleocr-via-docker--recommended)
  - [3B. Local Speech-to-Text (Faster-Whisper)](#3b-local-speech-to-text-faster-whisper)
  - [3C. Local AI Models (Ollama) — and How to Switch to Cloud (Gemini / Sarvam)](#3c-local-ai-models-ollama--and-how-to-switch-to-cloud-gemini--sarvam)
  - [3D. Anonymous Community (Single-Node Mode)](#3d-anonymous-community-single-node-mode)
  - [3E. In-App Assistant (Doctor Helper Button)](#3e-in-app-assistant-doctor-helper-button)
  - [3F. Redis Audio Cache](#3f-redis-audio-cache)
  - [3G. Android Patient App (Flutter)](#3g-android-patient-app-flutter)
- [Part 4: Verify Everything & Run Tests](#part-4-verify-everything--run-tests)
- [Part 5: Common Problems & Simple Fixes](#part-5-common-problems--simple-fixes)

---

## Before You Begin: What Parts Exist?

| Component | Required? | Port | Health Check | What it does |
|---|---|---|---|---|
| **Your Supabase Project** | **Yes** | Cloud | Supabase Dashboard | Stores your database tables, user accounts, and encrypted files. |
| **Backend API (`server/`)** | **Yes** | `4000` | `http://localhost:4000/health` | Single Node.js server handling REST API, Socket.IO, and (if configured) Community services inside the same process. |
| **Doctor Web App (`client/`)** | **Yes** | `5173` | `http://localhost:5173` | React website doctors use for patients, visits, reports, and notes. |
| **PaddleOCR (`PaddleOCRFastAPI/`)** | Optional | `8000` | `http://127.0.0.1:8000/health` | Reads uploaded lab report PDFs and photos. Best run with **Docker**. |
| **Whisper STT (`whisper-service/`)** | Optional | `8001` | `http://127.0.0.1:8001/health` | Turns consultation audio into text locally (no cloud key needed). |
| **Ollama (Local AI)** | Optional | `11434` | `ollama list` | Runs AI models on your own computer for notes drafting, similarity, assistant, and community screening. |
| **Redis** | Optional | `6379` | `redis-cli ping` | Temporary speed cache for consultation audio chunks. |
| **Flutter Mobile App (`mobile/`)** | Optional | Phone / Emulator | — | Android app for patients (check-ins, reports, recording, community). |

> **Important note on Check-in AI:** The prenatal check-in summary (`server/src/services/checkinAi.service.js`) does **not** have an Ollama/local LLM option yet. Without a `GEMINI_API_KEY`, it automatically uses a built-in **rule-based fallback** so it still works offline with zero cost.

---

## Part 1: Minimal Setup (Start Here — ~10 Minutes)

This gets the **Doctor Web App + Backend API + Supabase** working on your laptop with **no Docker, no GPU, no Python, no Flutter, and no paid API keys**.

### Step 1: Install the 2 basic tools
- **Node.js 20 or newer (recommended: v24)** — download from [nodejs.org](https://nodejs.org/). (Comes with `npm`.)
- **Git** — download from [git-scm.com](https://git-scm.com/).

Check they work:
```bash
node -v    # should print v20.x or v24.x
npm -v     # should print 10.x or higher
git --version
```

### Step 2: Fork, clone, and run the minimal setup script
1. Click **Fork** on [github.com/Jayant-Chaudhary/medBrief](https://github.com/Jayant-Chaudhary/medBrief) if you plan to open a pull request.
2. Clone your fork (or clone the main repo directly just to explore):
```bash
git clone https://github.com/<your-username>/medBrief.git
# Or main repo: git clone https://github.com/Jayant-Chaudhary/medBrief.git
cd medBrief
```
*(When submitting a PR, create a branch in your fork, push it, and open a PR targeting `master`.)*

Run the setup script for your computer:

- **Linux / macOS:**
  ```bash
  chmod +x setup.sh start-all.sh
  ./setup.sh
  ```
- **Windows (PowerShell):**
  ```powershell
  Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
  .\setup.ps1
  ```
- **Windows (Command Prompt / CMD):**
  ```cmd
  setup.bat
  ```

What this script does (and nothing extra):
1. Checks `node`, `npm`, and `git`.
2. Copies `server/.env.example` → `server/.env` and `client/.env.example` → `client/.env` (it never overwrites existing `.env` files).
3. Runs `npm install` inside `server/` and `client/`.
4. Generates a **4096-bit RSA keypair** (used to encrypt uploaded files) and saves it to `server/.env`.

### Step 3: Set up your own Supabase project
Follow **[Part 2: Full Supabase Setup Guide](#part-2-full-supabase-setup-guide)** right below to:
1. Create a free project at [supabase.com](https://supabase.com).
2. Apply all **42 migrations** (which build all tables, security rules, the `metric_dictionary`, and the 3 private storage buckets).
3. Run `supabase/seed/seed.sql` for sample questionnaire/checklist/quick-action templates.
4. Set the Auth redirect URLs.

### Step 4: Fill in the minimum `.env` values

Open **`server/.env`** and update these lines with your own Supabase keys (from **Supabase Dashboard → Project Settings → API**):
```env
PORT=4000
NODE_ENV=development
CLIENT_APP_URL=http://localhost:5173

# From your own Supabase project
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Let newly registered doctors verify themselves during local development
DEMO_SELF_VERIFY=true

# Secret strings for local development (change to random long strings in production)
SESSION_TOKEN_SECRET=change-this-to-a-long-random-string
STORAGE_PROXY_HMAC_SECRET=change-this-to-another-long-random-string
```
*(Leave `STORAGE_ENCRYPTION_RSA_PUBLIC_KEY` and `STORAGE_ENCRYPTION_RSA_PRIVATE_KEY` as generated by `setup.*`!)*

Open **`client/.env`** and update:
```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_API_BASE_URL=http://localhost:4000
```

> **Never share or commit `.env` files.** They are already listed in `.gitignore`. Especially never put `SUPABASE_SERVICE_ROLE_KEY` into `client/.env` or `mobile/config.json`.

### Step 5: Start the app
- **Linux / macOS:** `./start-all.sh --core-only`
- **Windows (PowerShell):** `.\start-all.ps1 -CoreOnly`
- **Windows (Command Prompt):** `start-all.bat`

Wait a few seconds, then open:
- **Backend health check:** `http://localhost:4000/health` (should show `{"status":"ok",...}`)
- **Doctor Web App:** `http://localhost:5173`

### Step 6: Create and verify your first doctor account
1. Sign up as a clinician on `http://localhost:5173`.
2. Because `DEMO_SELF_VERIFY=true` and `NODE_ENV=development`, click **Verify Account** on the verification-pending page.
3. Or verify from the terminal inside `server/`:
   ```bash
   cd server
   npm run verify-clinician -- your-email@example.com
   ```

That's it—you have a working local setup!

---

## Part 2: Full Supabase Setup Guide

Every contributor uses **their own** Supabase project (there is no shared database and no private patient dataset to download).

### 1. Create a Supabase project
1. Go to [supabase.com](https://supabase.com), sign in, and click **New Project**.
2. Pick a name, database password (save it somewhere safe!), and nearest region.
3. Wait 1–2 minutes for provisioning.
4. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL` / `VITE_SUPABASE_URL`)
   - **anon / public key** (`SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY`)
   - **service_role key** (`SUPABASE_SERVICE_ROLE_KEY` — backend only!)

### 2. Configure Auth Redirect URLs
Go to **Authentication → URL Configuration** in your Supabase Dashboard:
- **Site URL:** `http://localhost:5173`
- **Redirect URLs:** add:
  - `http://localhost:5173/*`
  - `http://localhost:4000/*`

### 3. Apply all 42 database migrations

You can do this either with the **Supabase CLI** (fastest) or manually in the **SQL Editor**.

#### Option A: Supabase CLI (Recommended)
```bash
# Run from the repository root (uses npx, no global install required)
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```
*(You can find `YOUR_PROJECT_REF` in your Supabase URL: `https://<YOUR_PROJECT_REF>.supabase.co`.)*

#### Option B: Manual SQL Editor
Open **SQL Editor → New Query** in the Supabase Dashboard, and run each file in `supabase/migrations/` **one by one, in this exact order**:

<details>
<summary>Click to expand all 42 migration files in order</summary>

**Core Schema & Lab Report Dictionary (12 files)**
1. `20260919000000_init_schema.sql`
2. `20260921000000_add_clinician_details.sql`
3. `20260921000001_update_clinician_verification.sql`
4. `20260923000000_expand_metric_dictionary.sql` *(seeds reference metric dictionary)*
5. `20260924000000_reports_sharing_and_profiles.sql` *(creates `lab-reports` & `prescriptions` buckets)*
6. `20260924000001_add_appointment_questionnaires.sql`
7. `20260925000000_add_questionnaire_response_detail.sql`
8. `20260925000001_clinician_checklists.sql`
9. `20260926000000_text_questions.sql`
10. `20260926000001_unflag_confident_unmatched_metrics.sql`
11. `20260926000002_comprehensive_metric_dictionary.sql` *(expands reference metric dictionary)*
12. `20260928000000_metric_source_location.sql`

**Community & Maternal Record (16 files)**
13. `20261027000000_community_identity.sql`
14. `20261028000000_community_storage.sql`
15. `20261028000001_community_capabilities.sql`
16. `20261028000002_maternal_record.sql`
17. `20261028000003_community_read.sql`
18. `20261028000004_community_submit.sql`
19. `20261028000005_community_actions.sql`
20. `20261028000006_community_care.sql`
21. `20261028000007_community_jobs.sql`
22. `20261028000008_community_reveal.sql`
23. `20261028000009_community_launch_gate.sql`
24. `20261028000010_community_management.sql`
25. `20261028000011_community_configuration.sql`
26. `20261028000012_community_username.sql`
27. `20261028000013_community_username_lock.sql`
28. `20261028000014_maternity_lab_import.sql`

**Consultation Audio, Medication Checks, Check-Ins & Devices (14 files)**
29. `20261029000000_consult_sessions.sql`
30. `20261029000001_audio_chunks.sql`
31. `20261029000002_transcription.sql`
32. `20261030000000_medication_template_feedback.sql`
33. `20261101000000_consult_audio_gaps.sql`
34. `20261102000000_consult_audio_gap_recovery.sql`
35. `20261102000001_consult_audio_orchestration.sql`
36. `20261102000002_consult_drafts.sql`
37. `20261102000005_require_template_approval.sql`
38. `20261103000000_pregnancy_checkin_ai.sql`
39. `20261103100000_pregnancy_checkin_cadence.sql`
40. `20261104000000_atomic_draft_review.sql`
41. `20261104100000_patient_device_metrics.sql`
42. `20261105000000_oss_storage_and_rls_fixes.sql` *(creates private `consult-audio` bucket + enables RLS on `appointment_lab_reports`)*

</details>

> **Note:** The lab `metric_dictionary` reference table is created and populated automatically by migrations `20260923000000` and `20260926000002`.

### 4. Verify your 3 private Storage buckets
Go to **Storage** in the Supabase Dashboard. After running the migrations, you should see these 3 buckets—all marked **Private** (`public = false`):
- `lab-reports` — encrypted lab report PDFs and images
- `prescriptions` — encrypted prescription files
- `consult-audio` — encrypted consultation audio chunks

All files are encrypted on your Node server (AES-256-GCM + RSA-4096) and served only through short-lived HMAC-signed proxy URLs (`/api/storage/file`). **Do not make these buckets public.**

### 5. Load optional synthetic seed data
Run these in **Supabase SQL Editor** only if you want starter templates or demo fixtures (everything is synthetic):
- **Recommended basic starter (`supabase/seed/seed.sql`):** adds 6 sample pre-visit questionnaire questions, 4 checklist rules, and 4 clinician quick-action templates.
- **Medication/allergy demo (`supabase/seeds/medication_allergy_demo.sql`):** optional synthetic fictional medication entries (`DEMO ONLY`).
- **Community demo (`supabase/seeds/community_demo.sql`):** optional synthetic test community settings and 3 tags.
  - First sign up a test doctor account in the app.
  - Copy that user's UUID from **Authentication → Users**.
  - Replace `'00000000-0000-0000-0000-000000000000'` in `supabase/seeds/community_demo.sql` with that UUID before running it.

*(If you also want to test the standalone UCI Maternal Health Risk / MTS-Dialog CSV format converter for Patient Similarity, run `cd server && node scripts/importPublicMaternalDataset.js`. It prints sample adapted records locally and does not write to Supabase.)*

---

## Part 3: Independent Module Guides (Install Only What You Need)

Each guide below works on its own.

### 3A. Lab Report OCR (PaddleOCR via Docker — Recommended)

Health-On uses `PaddleOCRFastAPI/` (wrapping the pipeline in `ocr/`) to read lab reports:
- **Digital PDFs** are read directly with `pdfplumber` / `PyMuPDF` (fast, no OCR needed).
- **Scans & photos** automatically fall back to **PaddleOCR 3.7** using **`PP-OCRv6_small_det`** and **`PP-OCRv6_small_rec`**, plus **`PP-LCNet_x1_0_doc_ori`** for photo auto-rotation.

#### Recommended: Docker Compose (same on Windows, Linux & macOS)
1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/macOS) or `docker.io docker-compose-v2` (Linux).
2. From the **repository root**, run:
   ```bash
   docker compose -f PaddleOCRFastAPI/docker-compose.yml up -d --build
   ```
   *The first build takes a few minutes because it downloads and bakes the PP-OCRv6 models into the Docker image so future restarts are instant.*
3. Wait until the health check reports `"ready"`:
   ```bash
   curl http://127.0.0.1:8000/health
   # {"status":"ok","ocr_models":"ready"}
   ```
   *(You can also browse `http://127.0.0.1:8000/docs`.)*
4. Make sure `server/.env` has:
   ```env
   OCR_SERVICE_URL=http://localhost:8000
   OCR_TIMEOUT_MS=180000
   ```
5. To stop it:
   ```bash
   docker compose -f PaddleOCRFastAPI/docker-compose.yml down
   ```

> **Optional GPU / tuning settings** (environment variables in `PaddleOCRFastAPI/docker-compose.yml`):
> - `OCR_DET_MODEL=PP-OCRv6_medium_det` / `OCR_REC_MODEL=PP-OCRv6_medium_rec` on GPU hosts
> - `OCR_DEVICE=cpu` to force CPU
> - `OCR_IMAGE_AUTOROTATE=true` (on by default for phone photos)

#### Alternative: Local Python `.venv` (if you don't want Docker)
On Linux (Ubuntu/Debian), install system libraries first:
```bash
sudo apt update && sudo apt install -y libgl1 libgomp1 libglib2.0-0
```
Then create a virtual environment inside `PaddleOCRFastAPI/`:
```bash
cd PaddleOCRFastAPI
python3 -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1
```
*(Run only `--workers 1` because each worker loads its own copy of the OCR models into RAM.)*

---

### 3B. Local Speech-to-Text (Faster-Whisper)

By default, `server/.env.example` sets **`STT_PROVIDER=local`**, which talks to `whisper-service/` on port `8001`. It works on both **CPU** (`int8`) and **NVIDIA CUDA GPU** (`float16`).

**On Linux / macOS:**
```bash
cd whisper-service
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
bash run.sh
```

**On Windows (PowerShell):**
```powershell
cd whisper-service
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8001
```

Verify it works:
```bash
curl http://127.0.0.1:8001/health
```
*(The first transcription downloads the Whisper `base` model automatically. Set `WHISPER_MODEL=small` or `large-v3-turbo` if you have a strong GPU.)*

> **No microphone / GPU / Python?** Change `STT_PROVIDER=fake` in `server/.env` to test the consultation workflow with synthetic transcripts, or switch to **Sarvam** cloud STT (see Section 3C below).

---

### 3C. Local AI Models (Ollama) — and How to Switch to Cloud (Gemini / Sarvam)

All AI features that support local models default to **Ollama** (running privately on your own computer).

#### Set up Ollama locally
1. Install Ollama from [ollama.com/download](https://ollama.com/download).
2. Download the default models (one-time download):
   ```bash
   ollama pull qwen3:8b      # Used for notes drafting, patient similarity, and community screening
   ollama pull gemma4:e4b    # Used for the in-app assistant (optional)
   ```
3. Check Ollama is running:
   ```bash
   ollama list
   ```
   *(Ollama runs locally on `http://127.0.0.1:11434`.)*

#### How to switch to cloud models (Gemini or Sarvam)

If you prefer not to run models locally (for example, low RAM or no GPU), edit `server/.env`. **All Gemini features use the same consistent default model: `gemini-flash-lite-latest`.**

> **Privacy reminder:** Only send **synthetic data** to cloud AI providers unless you have an appropriate data agreement in place.

| Feature | Default (Local) | Switch to Cloud in `server/.env` | Test/Offline Mode |
|---|---|---|---|
| **Consultation Speech-to-Text** | `STT_PROVIDER=local` | `STT_PROVIDER=sarvam`<br>`SARVAM_API_KEY=<your-key>` | `STT_PROVIDER=fake` |
| **Clinical Notes Drafting** | `DRAFT_MODEL_PROVIDER=local`<br>`LOCAL_LLM_MODEL=qwen3:8b` | `DRAFT_MODEL_PROVIDER=gemini`<br>`GEMINI_API_KEY=<your-key>`<br>`GEMINI_DRAFT_MODEL=gemini-flash-lite-latest` | `DRAFT_MODEL_PROVIDER=fake` |
| **Patient Similarity** | `PATIENT_SIMILARITY_PROVIDER=local`<br>`LOCAL_LLM_MODEL=qwen3:8b` | `PATIENT_SIMILARITY_PROVIDER=gemini`<br>`GEMINI_API_KEY=<your-key>`<br>`PATIENT_SIMILARITY_GEMINI_MODEL=gemini-flash-lite-latest` | `PATIENT_SIMILARITY_PROVIDER=fake` |
| **In-App Assistant** | `LLM_PROVIDER=ollama`<br>`LLM_MODEL=gemma4:e4b` | `LLM_PROVIDER=gemini`<br>`GEMINI_API_KEY=<your-key>`<br>`LLM_MODEL=gemini-flash-lite-latest` | `LLM_PROVIDER=fake` |
| **Community Moderation** | `COMMUNITY_LLM_PROVIDER=ollama`<br>`COMMUNITY_MODEL=qwen3:8b` | `COMMUNITY_LLM_PROVIDER=gemini`<br>`GEMINI_API_KEY=<your-key>`<br>`COMMUNITY_GEMINI_MODEL=gemini-flash-lite-latest` | `COMMUNITY_LLM_BYPASS=true` *(dev only)* |
| **Prenatal Check-in AI Brief** | **No Ollama support yet** *(uses rule-based fallback automatically)* | `GEMINI_API_KEY=<your-key>`<br>`GEMINI_MODEL=gemini-flash-lite-latest` | Leave `GEMINI_API_KEY` empty |

> [!NOTE]
> The **Prenatal Check-in AI Brief** (`server/src/services/checkinAi.service.js`) does **not** currently support Ollama/local LLMs. If `GEMINI_API_KEY` is blank or unreachable, it cleanly falls back to a deterministic rule-based summary.

---

### 3D. Anonymous Community (Single-Node Mode)

The Community subsystem uses a **single-Node.js architecture**. You do **not** need 4 separate terminals or separate services.

When configured in `server/.env`, `server/src/app.js` automatically starts:
- the internal Identity loopback listener (`127.0.0.1:4101`),
- the internal Safety/moderation loopback listener (`127.0.0.1:4102`), and
- the background queue sweeper

all inside the same Node.js process (`COMMUNITY_AUTO_START_SERVICES=true`). If you leave the community DB URLs blank, the main API simply skips Community and starts normally.

#### To enable Community on your own Supabase project:
1. **Create the 4 least-privilege Postgres login roles:**
   - Open `supabase/community_roles_setup.sql`.
   - Replace every `<REPLACE_WITH_STRONG_PASSWORD_*>` with a unique strong password.
   - Run it once in your **Supabase SQL Editor**.
   - *(It also sets `log_statement = 'none'` and `log_min_error_statement = 'panic'`, which `server/src/community/database.js` checks before every query.)*
   - *(The Node backend connects directly via bounded per-role `pg` connection pools — the `psql` CLI is **not** required at runtime.)*
2. **Add these settings to `server/.env`:**
   ```env
   COMMUNITY_AUTO_START_SERVICES=true
   COMMUNITY_IDENTITY_SERVICE_KEY=<random-string-at-least-32-chars>
   COMMUNITY_SAFETY_SERVICE_KEY=<different-random-string-at-least-32-chars>
   COMMUNITY_DATABASE_URL=postgresql://medbrief_api_login:<password>@db.<YOUR_PROJECT_REF>.supabase.co:5432/postgres?sslmode=verify-full
   COMMUNITY_IDENTITY_DATABASE_URL=postgresql://medbrief_identity_login:<password>@db.<YOUR_PROJECT_REF>.supabase.co:5432/postgres?sslmode=verify-full
   COMMUNITY_SAFETY_DATABASE_URL=postgresql://medbrief_safety_login:<password>@db.<YOUR_PROJECT_REF>.supabase.co:5432/postgres?sslmode=verify-full
   COMMUNITY_JOBS_DATABASE_URL=postgresql://medbrief_jobs_login:<password>@db.<YOUR_PROJECT_REF>.supabase.co:5432/postgres?sslmode=verify-full
   # Optional legacy fallback when safety + jobs share one login:
   # COMMUNITY_WORKER_DATABASE_URL=postgresql://medbrief_safety_login:<password>@db.<YOUR_PROJECT_REF>.supabase.co:5432/postgres?sslmode=verify-full

   # Optional bounded pool limits & timeouts (per capability role pool)
   COMMUNITY_DB_POOL_MAX=5
   COMMUNITY_DB_POOL_IDLE_TIMEOUT_MS=30000
   COMMUNITY_DB_CONNECT_TIMEOUT_MS=5000
   COMMUNITY_DB_STATEMENT_TIMEOUT_MS=15000
   COMMUNITY_DB_QUERY_TIMEOUT_MS=20000
   COMMUNITY_DB_MAX_LIFETIME_SEC=300
   COMMUNITY_DB_MAX_RESPONSE_BYTES=2000000

   # Local dev default (synthetic data only; skips LLM moderation while keeping
   # regex contact removal + keyword safety rules active)
   COMMUNITY_LLM_BYPASS=true
   ```
   *(Leave `COMMUNITY_RULES_FILE` blank to automatically use the bundled `server/src/config/community-rules.json`.)*
3. **Seed synthetic community tags/settings** using `supabase/seeds/community_demo.sql` (replace the placeholder UUID first—see Part 2, Step 5).
4. **Start the server:** `./start-all.sh` (or `.\start-all.ps1` / `start-all.bat`) automatically sets `NODE_ENV=development` and `COMMUNITY_LLM_BYPASS=true`.
   - To test full local Ollama moderation instead: `./start-all.sh --ollama` (or `.\start-all.ps1 -Ollama`).
   - To test Gemini moderation instead: `./start-all.sh --gemini` (or `.\start-all.ps1 -Gemini`).

#### Reproducing the DB-Level Pool Benchmark (Optional)
Requires local PostgreSQL 16 binaries (`initdb`, `pg_ctl`, `psql`) — never uses `.env` or hosted credentials:
```bash
# Baseline (commit 3714a91, per-query psql spawning)
git show 3714a91:server/src/community/database.js > /tmp/medbrief-baseline-db.js
node server/scripts/benchCommunityDb.js --pg-bin /path/to/postgres/bin --adapter /tmp/medbrief-baseline-db.js --label baseline-3714a91-psql --iterations 50 --warmup 3 --concurrency 10 --concurrent-ops 50

# Current pooled pg adapter
node server/scripts/benchCommunityDb.js --pg-bin /path/to/postgres/bin --label pooled-pg --iterations 50 --warmup 3 --concurrency 10 --concurrent-ops 50
```
*(Spins up a disposable cluster on `127.0.0.1` with synthetic data only and measures DB-adapter latency, not end-to-end API/WAN TLS latency. Its test fixture uses `INHERIT` logins to match `supabase/tests/run-community-workflows.sh`, whereas `supabase/community_roles_setup.sql` specifies `NOINHERIT`.)*

> **Production reminder:** `COMMUNITY_LLM_BYPASS=true` is **refused** outside `NODE_ENV=development` / `test`. In production, set `COMMUNITY_LLM_BYPASS=false` and configure either Ollama or Gemini.

---

### 3E. In-App Assistant (Doctor Helper Button)

The assistant is turned **off** by default. To turn it on with local Ollama (`ollama pull gemma4:e4b`):

1. Add to **`server/.env`**:
   ```env
   ASSISTANT_ENABLED=true
   ASSISTANT_AGENT_LOOP=true
   ASSISTANT_ACTIONS_ENABLED=true   # lets it click Save/Send after you press Confirm
   LLM_PROVIDER=ollama
   LLM_MODEL=gemma4:e4b
   ```
2. Add to **`client/.env`**:
   ```env
   VITE_ASSISTANT_ENABLED=true
   ```
3. Restart both `server` and `client`, then sign in as a verified doctor.

More details: [docs/assistant/SETUP.md](./docs/assistant/SETUP.md).

---

### 3F. Redis Audio Cache

Redis is completely optional. Supabase Storage is always the durable source of truth; Redis only speeds up temporary audio chunk lookups.

```bash
docker compose -f server/docker-compose.redis.yml up -d
```
Then set `CONSULT_AUDIO_CACHE_ENABLED=true` in `server/.env`. (Or run `./start-all.sh --with-redis`.)

---

### 3G. Android Patient App (Flutter)

The patient mobile app is optional.

1. Install the [Flutter SDK](https://docs.flutter.dev/get-started/install) (Dart SDK `>= 3.10.0 < 4.0.0`) and Android platform tools (`adb`).
2. Copy the config template inside `mobile/`:
   ```bash
   cd mobile
   cp config.example.json config.json    # Windows CMD: copy config.example.json config.json
   flutter pub get
   ```
3. Edit `mobile/config.json` with **your own** Supabase URL and public/anon key (never the service-role key!):
   - **Real Android phone over USB (`adb reverse`):** `"API_BASE_URL": "http://127.0.0.1:4000"`
   - **Android Emulator:** `"API_BASE_URL": "http://10.0.2.2:4000"`
4. Run on a USB-connected phone (with **USB Debugging** ON and Wi-Fi/mobile data ON for Supabase):
   ```bash
   adb devices
   adb reverse tcp:4000 tcp:4000
   flutter run --dart-define-from-file=config.json
   ```
   *(Re-run `adb reverse tcp:4000 tcp:4000` anytime you unplug and reconnect the USB cable.)*

> **Firebase push notifications are optional and NOT included.** This repository intentionally omits `google-services.json`. The Android app builds and runs cleanly without it—push notifications simply stay disabled unless you add your own Firebase project's `google-services.json` (which is git-ignored) and set `COMMUNITY_FCM_CREDENTIALS_FILE` on the server.

For Windows-specific phone commands, see [mobile/RUN_DEVICE_WINDOWS.md](./mobile/RUN_DEVICE_WINDOWS.md).

---

## Part 4: Verify Everything & Run Tests

### Check running services
```bash
# Linux / macOS
./start-all.sh --status

# Windows PowerShell
.\start-all.ps1 -Status
```

### Run automated test suites
All tests use **synthetic mock data**—no real patient records are needed.

```bash
# Backend API (91 test suites, Jest)
cd server && npm test

# Doctor web app (Vitest)
cd client && npm test

# OCR routing & parsing unit tests (works without PaddleOCR installed)
cd ocr && python3 -m unittest discover -s tests

# Mobile app (requires Flutter SDK)
cd mobile && flutter test
```

---

## Part 5: Common Problems & Simple Fixes

| Problem | Why it happens | Simple fix |
|---|---|---|
| **Windows: `setup.ps1 cannot be loaded because running scripts is disabled`** | PowerShell blocks local scripts by default. | Run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first. |
| **Windows: `\r: command not found` in `.sh` files** | Git checked out Windows line endings (`CRLF`). | Run `git config --global core.autocrlf input` and re-checkout the script. |
| **Server warns about missing Supabase or encryption keys** | `server/.env` has placeholder values or wasn't generated. | Fill `SUPABASE_*` keys, then run `cd server && npm run generate-keys`. |
| **Doctor stuck on "verification pending" page** | New clinicians require verification by default. | Set `NODE_ENV=development` and `DEMO_SELF_VERIFY=true`, OR run `cd server && npm run verify-clinician -- <email>`. |
| **OCR health returns `"ocr_models": "pending"`** | PaddleOCR is still loading/downloading models on startup. | Wait 30–60 seconds and check `http://127.0.0.1:8000/health` again. |
| **OCR Docker container won't start** | Docker Desktop isn't running, or port `8000` is busy. | Start Docker Desktop, or check what is using port `8000`. |
| **Linux OCR `.venv` fails with `libGL.so.1` missing** | Missing OpenCV/OpenGL system libraries. | Run `sudo apt install -y libgl1 libgomp1 libglib2.0-0` (or use Docker instead). |
| **Whisper not transcribing** | `whisper-service` isn't running on port `8001`. | Start it (Section 3B) or temporarily set `STT_PROVIDER=fake` in `server/.env`. |
| **Community skipped at startup** | Missing `COMMUNITY_*_DATABASE_URL` or service keys. | Normal if you don't need Community! Otherwise check Section 3D (ensure each role login URL and service key is set; `psql` is no longer required at runtime). |
| **Phone app says "Check your internet connection"** | USB `adb reverse` reset, or phone has no internet for Supabase. | Re-run `adb reverse tcp:4000 tcp:4000` and confirm Wi-Fi/mobile data is ON. |
| **Port `4000` or `5173` already in use** | An older process is still running. | Run `./start-all.sh --stop` (Linux/macOS) or `.\start-all.ps1 -Stop` (Windows). |
| **Check-in brief ignores Ollama** | `checkinAi.service.js` does not support Ollama yet. | Expected—it uses the rule-based fallback unless `GEMINI_API_KEY` is set. |
