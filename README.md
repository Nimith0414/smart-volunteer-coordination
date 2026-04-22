# 🚀 Smart Volunteer Coordination — Backend Infrastructure

A data-driven volunteer coordination system for matching volunteers to community needs. Built with Google Cloud technologies.

## 📁 Project Structure

```
smart-volunteer-coordination/
├── backend/
│   ├── shared/                    ← Reusable code (types, DB helpers, auth)
│   │   └── src/
│   │       ├── types.ts           ← Data shapes (Volunteer, Need, Task, etc.)
│   │       ├── firestore.ts       ← Database operations (CRUD + geo queries)
│   │       ├── pubsub.ts          ← Message publishing/parsing
│   │       ├── storage.ts         ← File upload/download helpers
│   │       ├── auth.ts            ← Firebase Auth middleware
│   │       └── index.ts           ← Exports everything
│   ├── services/
│   │   ├── ingestion-service/     ← Receives raw data (PDFs, images, CSV)
│   │   ├── volunteer-service/     ← Volunteer CRUD + nearby search
│   │   ├── needs-service/         ← Community needs + heatmap data
│   │   └── dispatch-service/      ← Smart matching + task assignment
│   └── scripts/
│       └── seed.ts                ← Fills database with test data
├── firebase.json                  ← Emulator configuration
├── firestore.rules                ← Database security rules
└── storage.rules                  ← File storage security rules
```

## 🏃 Quick Start (Step by Step)

### Step 1: Start Firebase Emulators
Open a terminal in this folder and run:
```bash
npm run emulators
```
This starts local versions of Firestore, Auth, Storage, and Pub/Sub.
Once running, open **http://localhost:4000** in your browser — you'll see the Emulator UI dashboard!

### Step 2: Seed Test Data  
Open a **second terminal** and run:
```bash
npx ts-node backend/scripts/seed.ts
```
This fills the emulator database with 8 volunteers, 7 community needs, and 3 organizations (all based in Bangalore).

### Step 3: Start a Service
Open a **third terminal** and run any service:
```bash
npm run dev:ingestion    # Port 8080 — Data ingestion
npm run dev:volunteer    # Port 8081 — Volunteer profiles
npm run dev:needs        # Port 8082 — Community needs
npm run dev:dispatch     # Port 8083 — Task dispatch
```

### Step 4: Test with curl or Postman
```bash
# Health check
curl http://localhost:8081/health

# List all volunteers (needs auth token in production, 
# but you can temporarily remove auth for testing)
curl http://localhost:8081/volunteers
```

## 🔌 API Endpoints

### Ingestion Service (port 8080)
| Method | Endpoint | What it does |
|--------|----------|-------------|
| POST | `/ingest` | Submit data metadata |
| POST | `/upload` | Upload a file (PDF/image/audio) |
| POST | `/upload-url` | Get direct upload URL |
| POST | `/batch` | Upload CSV batch |

### Volunteer Service (port 8081)
| Method | Endpoint | What it does |
|--------|----------|-------------|
| POST | `/volunteers` | Register new volunteer |
| GET | `/volunteers` | List all volunteers |
| GET | `/volunteers/:id` | Get volunteer profile |
| PUT | `/volunteers/:id` | Update profile |
| PATCH | `/volunteers/:id/status` | Toggle active/inactive |
| GET | `/volunteers/search/nearby` | Find nearby volunteers |
| GET | `/volunteers/stats/summary` | Dashboard stats |

### Needs Service (port 8082)
| Method | Endpoint | What it does |
|--------|----------|-------------|
| POST | `/needs` | Report a new need |
| GET | `/needs` | List needs (filtered) |
| GET | `/needs/:id` | Get need details |
| PUT | `/needs/:id` | Update need |
| PATCH | `/needs/:id/urgency` | Update urgency score |
| GET | `/needs/heatmap/data` | Heat map data |
| GET | `/needs/stats/summary` | Dashboard stats |

### Dispatch Service (port 8083)
| Method | Endpoint | What it does |
|--------|----------|-------------|
| POST | `/dispatch` | Trigger smart matching |
| POST | `/dispatch/assign` | Manual volunteer assignment |
| GET | `/tasks/:id` | Get task details |
| GET | `/tasks` | List tasks |
| PATCH | `/tasks/:id/status` | Update task status |
| POST | `/tasks/:id/feedback` | Submit outcome feedback |

## 🧠 How the Smart Matching Works

When a need is created with urgency ≥ 8 (critical):
1. System finds all active volunteers within 20km
2. Scores each on: **Skills (40pts)** + **Proximity (30pts)** + **Availability (15pts)** + **Rating (15pts)**
3. Auto-assigns the highest scoring volunteer
4. Sends push notification via FCM

For urgency < 8: Returns a ranked candidate list for the admin to choose from.

## 🔧 Tech Stack
- **Runtime**: Node.js + TypeScript
- **Framework**: Express.js
- **Database**: Firestore (NoSQL)
- **Messaging**: Google Cloud Pub/Sub
- **Storage**: Google Cloud Storage
- **Auth**: Firebase Authentication
- **Deployment**: Cloud Run (containers)
