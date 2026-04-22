# Walkthrough — Smart Volunteer Coordination Backend

## 🎉 Deployment Complete — Everything is LIVE!

Your entire backend infrastructure is built, tested locally, and **deployed to Google Cloud Platform**.

---

## Live Service URLs

| Service | URL | Status |
|---------|-----|--------|
| 🔄 Ingestion | https://ingestion-service-111267360502.asia-south1.run.app | ✅ Healthy |
| 👤 Volunteer | https://volunteer-service-111267360502.asia-south1.run.app | ✅ Healthy |
| 📋 Needs | https://needs-service-111267360502.asia-south1.run.app | ✅ Healthy |
| 🚀 Dispatch | https://dispatch-service-111267360502.asia-south1.run.app | ✅ Healthy |

Test any service by visiting its `/health` endpoint in your browser!

---

## GCP Resources Created

| Resource | Details |
|----------|---------|
| **Project** | `smart-vol-coord-prod` |
| **Region** | `asia-south1` (Mumbai) |
| **Firestore** | Native mode database |
| **Pub/Sub Topics** | 6 topics (raw-data-ingested, need-identified, volunteer-matched, task-assigned, task-completed, dead-letter) |
| **Cloud Run** | 4 services deployed |
| **Artifact Registry** | `svc-images` repository with 4 Docker images |
| **Firestore Rules** | Deployed — role-based access control |
| **Storage Rules** | Deployed — 10MB limit, PDFs/images/audio only |

---

## Architecture Overview

```
Flutter App → Firebase Auth (JWT tokens)
                │
                ▼
    ┌─────────────────────────┐
    │   Cloud Run Services    │
    │  ┌───────────────────┐  │
    │  │ Ingestion (8080)  │──┤──→ Cloud Storage (files)
    │  │ Volunteer (8081)  │  │
    │  │ Needs     (8082)  │  │──→ Firestore (data)
    │  │ Dispatch  (8083)  │  │
    │  └───────────────────┘  │──→ Pub/Sub (events)
    └─────────────────────────┘
                │
                ▼
        Push Notifications (FCM)
```

---

## What Was Built

### Shared Library (`@svc/shared`)
- **types.ts** — Data models for Volunteer, Need, Task, Organization + Pub/Sub message schemas
- **firestore.ts** — CRUD helpers + geohash-based proximity search
- **pubsub.ts** — Event publishing/parsing
- **storage.ts** — File upload + signed URL generation
- **auth.ts** — Firebase Auth JWT verification + role-based access

### 4 Microservices (25 API endpoints total)

**Ingestion Service** — Receives raw data from the field
- `POST /ingest` — Submit data metadata
- `POST /upload` — Upload file (PDF/image/audio)
- `POST /upload-url` — Get direct upload URL
- `POST /batch` — Upload CSV batch

**Volunteer Service** — Manages volunteer profiles
- `POST /volunteers` — Register
- `GET /volunteers` — List all
- `GET /volunteers/:id` — Get profile
- `PUT /volunteers/:id` — Update profile
- `PATCH /volunteers/:id/status` — Toggle status
- `GET /volunteers/search/nearby` — Find nearby (geospatial)
- `GET /volunteers/stats/summary` — Dashboard stats

**Needs Service** — Manages community needs
- `POST /needs` — Report a need
- `GET /needs` — List (filterable)
- `GET /needs/:id` — Get details
- `PUT /needs/:id` — Update
- `PATCH /needs/:id/urgency` — Update urgency
- `GET /needs/heatmap/data` — Heat map data
- `GET /needs/stats/summary` — Dashboard stats

**Dispatch Service** — Smart matching engine
- `POST /dispatch` — Trigger smart matching
- `POST /dispatch/assign` — Manual assignment
- `GET /tasks/:id` — Task details
- `GET /tasks` — List tasks
- `PATCH /tasks/:id/status` — Update status
- `POST /tasks/:id/feedback` — Outcome feedback
- `POST /pubsub/need-identified` — Pub/Sub handler

### Smart Matching Algorithm
Scores volunteers on 4 factors (out of 100):
- **Skills match** — 40 points (most important)
- **Proximity** — 30 points (geohash-based)
- **Availability** — 15 points
- **Rating** — 15 points

Urgency ≥ 8 → Auto-assigns top volunteer + sends FCM push notification
Urgency < 8 → Returns ranked candidate list for admin to choose

---

## What Your Teammates Need

### For the Flutter Team
Share these live URLs — they can start building the UI immediately:
```
Base URLs:
  Ingestion:  https://ingestion-service-111267360502.asia-south1.run.app
  Volunteer:  https://volunteer-service-111267360502.asia-south1.run.app
  Needs:      https://needs-service-111267360502.asia-south1.run.app
  Dispatch:   https://dispatch-service-111267360502.asia-south1.run.app

Auth: All endpoints require Firebase Auth JWT token in header:
  Authorization: Bearer <firebase-id-token>
```

### For the ML/Data Team
Share the Pub/Sub topic names and message schemas (in `backend/shared/src/types.ts`):
- `raw-data-ingested` — triggered when new data enters the system
- `need-identified` — triggered when a new community need is created
- `task-completed` — triggered when a volunteer finishes a task (includes outcome feedback for model training)

---

## Local Development

The project still works locally with emulators:
```bash
npm run emulators                         # Start local Firebase
npx ts-node backend/scripts/seed.ts       # Load test data
npx ts-node backend/scripts/test-api.ts   # Run all tests
```

## Redeployment
To redeploy after code changes:
```bash
gcloud builds submit --config cloudbuild.yaml --project smart-vol-coord-prod
```
