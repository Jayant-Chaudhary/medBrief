# Health-On (MedBrief) — Maternal Health Support Platform

[![React](https://img.shields.io/badge/React-18.3-blue.svg?logo=react)](https://reactjs.org/)
[![Vite](https://img.shields.io/badge/Vite-5.3-646CFF.svg?logo=vite)](https://vitejs.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B%20%7C%2024-green.svg?logo=node.js)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.19-lightgrey.svg?logo=express)](https://expressjs.com/)
[![Flutter](https://img.shields.io/badge/Flutter-Android-02569B.svg?logo=flutter)](https://flutter.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688.svg?logo=fastapi)](https://fastapi.tiangolo.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%7C%20RLS-3ECF8E.svg?logo=supabase)](https://supabase.com/)
[![PaddleOCR](https://img.shields.io/badge/OCR-PaddleOCR%203.7%20%2F%20PP--OCRv6-orange.svg)](https://github.com/PaddlePaddle/PaddleOCR)
[![Faster-Whisper](https://img.shields.io/badge/STT-Faster--Whisper-red.svg)](https://github.com/SYSTRAN/faster-whisper)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](./LICENSE)

Welcome to **Health-On** (also called **MedBrief** in the codebase). It is an open-source maternal health platform built for **expectant mothers** and **doctors / clinic staff**.

It helps patients track symptoms, upload lab reports, and stay prepared between hospital visits—while helping doctors review organized summaries, draft consultation notes, and spot items that need closer attention.

> [!IMPORTANT]
> **Clinical safety rule:** Health-On **flags and prioritizes information for human review. It never diagnoses a medical condition.** All test data and seed fixtures in this repository are synthetic.

---

## OSCC × Hacksagon Weekly Challenge

Participating in **Open Source Code Camp (OSCC)**? Welcome! Here is how to contribute:

- **Pick an issue:** Work on any open issue—[#5](https://github.com/Jayant-Chaudhary/medBrief/issues/5) (assistant state tracking), [#6](https://github.com/Jayant-Chaudhary/medBrief/issues/6) (community performance & smooth UI), [#7](https://github.com/Jayant-Chaudhary/medBrief/issues/7) (community feature proposals), or a focused deliverable under [#8](https://github.com/Jayant-Chaudhary/medBrief/issues/8) (patient web parity)—and open a PR targeting `master` from **your fork**.
- **Hacksagon opportunity:** Top reviewed and merged PRs qualify for a **Hacksagon** chance, evaluated on code quality, test coverage, and adherence to the clinical-safety and privacy rules in [AGENTS.md](./AGENTS.md).
- **Before opening a PR:** Check existing open PRs first to avoid duplicate work, keep each PR focused on **one deliverable**, and fill in the `Labels:` line in the PR template (e.g., `Labels: bug, hacksagon, challenge-1`) so our auto-labeler tags it automatically.

---

## Start Here (Documentation Guide)

New to the project? Read these in order:

| Guide | Who it's for & what it covers |
|---|---|
| **[SETUP.md](./SETUP.md)** | **Beginners start here.** A fast minimal setup first, then separate step-by-step guides for Supabase, PaddleOCR (Docker), Whisper speech-to-text, Ollama local AI, Community, Redis, In-App Assistant, and the Android app. |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | **Plain-English system map.** Simple diagrams showing how the web app, mobile app, single-Node backend, OCR, Whisper, AI models, and Supabase fit together. |
| **[FEATURES.md](./FEATURES.md)** | **Feature walkthrough.** Deeper explanation of the 8 core product modules and their clinical workflows. |
| **[AGENTS.md](./AGENTS.md)** | **Contributor & safety rules.** Privacy, logging, RLS, and architecture rules every contributor should follow. |

---

## What's Inside (Simple Overview)

```mermaid
flowchart TD
    Doctor["Doctor Web App (client/)\nReact + Vite • Port 5173"]
    Patient["Patient Android App (mobile/)\nFlutter • Optional"]
    API["Backend API (server/)\nSingle Node.js Process • Port 4000\n(Includes Community Services In-Process)"]
    OCR["Lab Report OCR (PaddleOCRFastAPI/ + ocr/)\nDocker • Port 8000 • Optional"]
    Whisper["Local Speech-to-Text (whisper-service/)\nFaster-Whisper • Port 8001 • Optional"]
    Ollama["Local AI Models (Ollama)\nPort 11434 • Optional"]
    Supabase[("Your Own Supabase Project\nPostgreSQL + Auth + Private Storage")]

    Doctor <-->|REST + Socket.IO| API
    Patient <-->|HTTPS + Audio Chunks| API
    API <-->|PDF & Photo Parsing| OCR
    API <-->|Audio Transcription| Whisper
    API <-->|Drafting, Similarity, Assistant, Moderation| Ollama
    API <-->|Database + Encrypted Files| Supabase
```

> **Good news for beginners:** You do **not** need a GPU, Docker, paid API keys, or an Android phone just to run the core app. Start with **Supabase + Backend API + Doctor Web App** in [SETUP.md](./SETUP.md), then turn on extra modules whenever you need them.

---

## Local-First AI Defaults

Everything that uses AI or speech-to-text is configured to run **locally** by default, so your data stays on your machine and you can test without paying for cloud APIs:

| Feature | Default (Local) | Optional Cloud Switch |
|---|---|---|
| Consultation speech-to-text | `local` (Whisper on port `8001`) | `sarvam` (requires `SARVAM_API_KEY`) or `fake` |
| Clinical notes drafting | `local` (Ollama `qwen3:8b`) | `gemini` (`gemini-flash-lite-latest`) or `fake` |
| Patient similarity | `local` (Ollama `qwen3:8b`) | `gemini` (`gemini-flash-lite-latest`) or `fake` |
| In-app assistant | `ollama` (`gemma4:e4b`) | `gemini` (`gemini-flash-lite-latest`) |
| Community moderation | `ollama` *(bypassed with `COMMUNITY_LLM_BYPASS=true` in local dev scripts)* | `gemini` (`gemini-flash-lite-latest`) |
| **Prenatal check-in AI brief** | **Rule-based fallback** *(note: **Ollama is not wired here yet**)* | `GEMINI_API_KEY` (`gemini-flash-lite-latest`) |

See **[SETUP.md](./SETUP.md)** for exact `.env` settings for every option.

---

## Core Features at a Glance

1. **Prenatal Check-In Cadence** — Weekly milestone reviews, 30-second quick pulses, an always-open concern logger, and an emergency red-flag warning screen.
2. **Pre-Visit Clinical Brief** — Short summary of what changed between appointments, with Red/Amber/Green priority flags. Uses Gemini when configured or a deterministic rule-based engine offline (**no Ollama support yet**).
3. **Consultation Audio & Draft Notes** — Doctor (web) and patient (Android) can record together in short chunks (`15–25s`), transcribe via local Whisper or Sarvam, and generate editable draft notes for the doctor to review and approve.
4. **Lab Report Digitization (OCR)** — Reads digital PDFs directly with `pdfplumber`/`PyMuPDF`, and falls back to **PaddleOCR 3.7 (`PP-OCRv6_small`)** for scans and photos. Standardizes test names (e.g., `HGB` / `Hb` → `hemoglobin`) and flags uncertain rows for human review.
5. **Vitals & Home Monitoring** — Tracks BP, pulse, fetal heart rate, fundal height, weight, and optional Android Health Connect readings.
6. **In-App Assistant (Optional)** — Helps doctors navigate pages and fill forms—always waiting for the doctor to confirm before saving or sending.
7. **Post-Visit Checklists & Medication Checks** — Turns visit plans into patient checklists and checks draft prescriptions against allergies and reference rules.
8. **Anonymous Peer-Support Community** — Separates a patient's real identity from their community handle and runs **in-process** inside the main Node.js API (no separate 4-terminal setup required).

---

## 5-Minute Quick Start (Core App)

Full beginner instructions (including Windows CMD/PowerShell and Supabase setup) are in **[SETUP.md](./SETUP.md)**.

**Linux / macOS:**
```bash
# Fork Jayant-Chaudhary/medBrief on GitHub first, then clone your fork:
git clone https://github.com/<your-username>/medBrief.git
# (Or clone the main repo directly to explore: https://github.com/Jayant-Chaudhary/medBrief.git)
cd medBrief
./setup.sh
```

**Windows (PowerShell):**
```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\setup.ps1
```

**Windows (Command Prompt):**
```cmd
setup.bat
```

These scripts only do the minimal basics:
- check Node.js (`>= 20`, recommended `24`) and npm,
- copy `server/.env.example` → `server/.env` and `client/.env.example` → `client/.env`,
- install npm packages in `server/` and `client/`,
- generate a **4096-bit RSA keypair** for encrypting uploaded files.

Then:
1. Create your own free project at [supabase.com](https://supabase.com), run the migrations in `supabase/migrations/`, and paste your Supabase URL and keys into `server/.env` and `client/.env` (step-by-step in [SETUP.md](./SETUP.md#part-2-full-supabase-setup-guide)).
2. Start the core app:
   - Linux / macOS: `./start-all.sh --core-only`
   - Windows PowerShell: `.\start-all.ps1 -CoreOnly`
   - Windows CMD: `start-all.bat`
3. Open **http://localhost:5173** in your browser.

---

## Project Folder Map

```text
medBrief/
├── client/             # Doctor web dashboard (React, Vite, Tailwind CSS)
├── server/             # Single-Node backend API (Express, Socket.IO, Community in-process)
├── mobile/             # Optional Android patient app (Flutter)
├── PaddleOCRFastAPI/   # FastAPI wrapper + Docker setup for lab-report OCR
├── ocr/                # Core PDF/OCR extraction pipeline (called by PaddleOCRFastAPI)
├── whisper-service/    # Optional local Faster-Whisper speech-to-text server
├── supabase/           # Database migrations (42 files), config.toml, seeds, role template
├── docs/               # Deep-dive feature specs and technical guides
├── tools/              # Developer simulation and testing helpers
├── setup.sh/.ps1/.bat  # Minimal cross-platform setup scripts
├── start-all.sh/.ps1/.bat  # Local launchers (default to COMMUNITY_LLM_BYPASS=true in dev)
├── SETUP.md            # Beginner-friendly setup guide (start here!)
├── ARCHITECTURE.md     # Plain-English architecture & data flows
├── FEATURES.md         # Core feature descriptions
├── AGENTS.md           # Safety, privacy & contributor rules
└── LICENSE             # Apache License 2.0
```

---

## Running Tests

```bash
# Backend API tests (91 test suites, Jest)
cd server && npm test

# Doctor web app tests (Vitest)
cd client && npm test

# OCR routing & parsing unit tests (no PaddleOCR install needed)
cd ocr && python3 -m unittest discover -s tests

# Mobile app tests (requires Flutter SDK)
cd mobile && flutter test
```

---

## Privacy & Safety Summary

- **Never diagnoses:** UI copy and AI outputs only flag, summarize, and prioritize.
- **No sensitive data in logs:** Logs record IDs, counts, timings, and status codes—not names, audio, transcripts, or lab values.
- **Row-Level Security (RLS):** Enabled across database tables (including `appointment_lab_reports` in migration `20261105000000_oss_storage_and_rls_fixes.sql`).
- **Encrypted private storage:** Uploaded lab reports, prescriptions, and consultation audio are encrypted with **AES-256-GCM + RSA-4096** before being stored in private Supabase Storage buckets.
- **Synthetic data only:** All seeds, fixtures, and tests use fake placeholder data. No Firebase credentials are included in this repository.

---

## Contributing & License

Contributions for **OSS26** and beyond are welcome! Please read [AGENTS.md](./AGENTS.md) before opening a pull request so changes follow the project's safety, privacy, and testing rules.

Licensed under the **[Apache License 2.0](./LICENSE)**. Third-party vendored components (such as `PaddleOCRFastAPI/`) keep their own license files in their subdirectories.
