# FHIR Telehealth & Remote Vital Monitoring Platform

A FHIR R4-compliant Telehealth & Remote Patient Monitoring platform with multi-role portals (Patient, Doctor, Lab Technician, Admin), PostgreSQL persistence, and disease risk stratification.

## Project Structure

```text
FHIR_Telehealth/
├── frontend/                  # React + TypeScript + Vite + Tailwind CSS UI
│   ├── public/                # Static icons and assets
│   ├── src/
│   │   ├── assets/            # Images and static media
│   │   ├── components/        # Reusable UI components (BrandLogo, StatusBadge)
│   │   ├── context/           # Global contexts (ToastContext)
│   │   ├── data/              # Clinical reference datasets
│   │   ├── hooks/             # Reusable React hooks (useAuthUser)
│   │   ├── layouts/           # Role-aware AppShell layout
│   │   ├── pages/             # Role pages and clinical dashboards
│   │   ├── services/          # API client, FHIR R4 builder, risk evaluation
│   │   ├── utils/             # Clinical labels, units, role routing helpers
│   │   ├── App.tsx            # Route configuration
│   │   └── main.tsx           # React entry point
│   ├── .env                   # VITE_API_URL=http://localhost:5000
│   ├── index.html
│   ├── package.json
│   └── vite.config.ts
│
├── backend/                   # Express.js + TypeScript API server
│   ├── src/
│   │   ├── config/            # Environment & PostgreSQL connection setup
│   │   ├── controllers/       # Route handlers per domain
│   │   ├── middleware/        # RBAC and error handling middleware
│   │   ├── models/            # TypeScript models & fallback in-memory store
│   │   ├── routes/            # Express route definitions mounted at /api
│   │   ├── services/          # ML risk stratification inference logic
│   │   ├── utils/             # Role resolution utilities
│   │   ├── app.ts             # Express app factory
│   │   └── server.ts          # Standalone backend entry point (port 5000)
│   ├── .env                   # PORT=5000 and DATABASE_URL config
│   ├── package.json
│   └── tsconfig.json
│
├── ml-services/               # Trained diabetes model weights & Python training scripts
├── README.md
└── .gitignore
```

## Running Locally in Two VS Code Terminals

### Terminal 1 — Backend (Express + PostgreSQL)

```bash
cd backend
npm install
npm start
```

The backend runs on `http://localhost:5000`. Configure `DATABASE_URL` in `backend/.env` to connect to PostgreSQL / Neon (if omitted, the built-in in-memory store stays active).

### Terminal 2 — Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

The frontend runs on `http://localhost:5173` and communicates with the backend via `VITE_API_URL` in `frontend/.env`.
