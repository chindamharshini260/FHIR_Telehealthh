# FHIR Telehealth & Remote Vital Monitoring Platform

A FHIR R4-compliant Telehealth & Remote Patient Monitoring platform with three roles (Patient, Doctor, Admin), embedded **SQLite** persistence (`better-sqlite3`), persistent medical report storage, and calibrated Python + TypeScript clinical risk stratification across 8 conditions.

## Project Structure

```text
FHIR_Telehealth/
├── frontend/                  # React + TypeScript + Vite + Tailwind CSS UI
│   ├── public/                # Static icons and assets
│   └── src/
│       ├── components/        # Reusable UI components (BrandLogo, StatusBadge)
│       ├── context/           # Auth & Toast contexts
│       ├── data/              # Clinical reference datasets
│       ├── hooks/             # Reusable React hooks
│       ├── layouts/           # Role-aware AppShell layout
│       ├── pages/             # Role pages and clinical dashboards
│       ├── services/          # API client, FHIR R4 builder, risk evaluation
│       └── utils/             # Clinical labels, units, role routing helpers
├── backend/                   # Express + TypeScript API server (SQLite)
│   ├── data/                  # Local SQLite DB & uploaded medical reports (gitignored)
│   └── src/
│       ├── config/            # Env configuration & SQLite initialization (db.ts)
│       ├── controllers/       # Route handlers per domain
│       ├── middleware/        # Auth, RBAC, and error handling
│       ├── models/            # TypeScript interfaces
│       ├── routes/            # Express route definitions mounted at /api
│       ├── scripts/           # Optional PG-to-SQLite data transfer script
│       ├── services/          # Calibrated ML client + fallback risk engine
│       └── utils/             # Role helpers & persistent upload storage
├── ml-services/               # Flask ML microservice & calibrated clinical models
├── render.yaml                # Render Blueprint (Web + Persistent Disk + Python ML)
└── server.ts                  # Unified production & dev server entrypoint
```

## Database & Storage Paths

| Environment | SQLite Database (`DATABASE_PATH`) | Uploaded Medical Reports (`UPLOADS_DIR`) |
| --- | --- | --- |
| Local (Windows / macOS / Linux) | `backend/data/telehealth.db` | `backend/data/uploads` |
| Render Persistent Disk | `/var/data/telehealth.db` | `/var/data/uploads` |

Directories are created automatically on startup. SQLite runs in WAL mode with foreign keys enabled and a 5-second busy timeout for safe concurrent access.

## Running Locally (Windows / Linux / macOS)

### Prerequisites
- Node.js 20+
- Python 3.10+ (`pip install -r ml-services/requirements.txt`)

### Unified Mode (Recommended — Single Terminal)

```bash
npm install
npm --prefix frontend install
npm --prefix backend install
npm run dev
```

This starts the unified Express + Vite server on `http://localhost:3000` and spawns the Flask ML microservice on `http://127.0.0.1:5001` automatically.

### Optional: Migrating Existing PostgreSQL Records

If you have an existing PostgreSQL/Neon database and want to copy its rows into the SQLite file:

```bash
npm install --no-save pg
SOURCE_DATABASE_URL="postgres://user:pass@host:5432/dbname" npm run migrate:pg-to-sqlite
```

## Deploying on Render

1. Push the repository to GitHub/GitLab and create a **Blueprint** from `render.yaml`, or configure manually:
   - **Node Web Service (`fhir-telehealth`)**
     - Build Command: `npm install && npm --prefix frontend install && npm --prefix backend install && npm run build`
     - Start Command: `npm run start`
     - Persistent Disk mounted at `/var/data`
     - Environment variables:
       - `NODE_ENV=production`
       - `DATABASE_PATH=/var/data/telehealth.db`
       - `UPLOADS_DIR=/var/data/uploads`
       - `AUTH_SECRET=<random-secret>`
       - `FLASK_URL=<internal-url-of-python-ml-service>`
   - **Python Web Service (`fhir-telehealth-ml`)**
     - Build Command: `pip install -r ml-services/requirements.txt`
     - Start Command: `python ml-services/app.py`

## Hybrid ML Models & Clinical Guidelines (All 8 Conditions)

All 8 clinical conditions combine calibrated scikit-learn `.joblib` pipelines (`ml-services/models/`) with evidence-based medical guidelines and deterministic safety conflict resolution:

| Condition | Trained ML Algorithm | Medical Guideline | Held-Out Test ROC-AUC |
| --- | --- | --- | ---: |
| Heart Disease | `LogisticRegression` (UCI Cleveland) | AHA/ACC Cardiac | 0.9513 |
| Hypertension | `GradientBoosting_Calibrated` (Framingham) | AHA/ACC 2017 | 0.9573 |
| Diabetes | `HistGradientBoosting_Calibrated` (Clinical EHR) | ADA Standards | 0.9772 |
| Chronic Kidney Disease | `GradientBoosting_Calibrated` (CDC NHANES 2021–2023) | KDIGO 2024 | 0.8637 |
| Obesity | `RandomForest_Calibrated` (UCI Lifestyle Non-SMOTE) | WHO Adult BMI | 0.8938 |
| COPD | `HistGradientBoosting_Calibrated` (CDC NHANES 2009–2012) | GOLD COPD | 0.9167 |
| Asthma | `GradientBoosting_Calibrated` (CDC NHANES 2009–2012) | GINA Asthma | 0.8290 |
| Thyroid Disorders | `RandomForest_Calibrated` (UCI Garavan `thyroid0387`) | ATA Guidelines | 0.9929 |

See `docs/ML_MODELS_AND_CLINICAL_INTEGRATION.md` for full dataset details, preprocessing, conflict-resolution rules, limitations, and reproducible evaluation scripts (`ml-services/evaluate_performance.py`, `ml-services/tests/test_models_and_api.py`).
