// ============================================================
// SEED DATA SCRIPT — Fills the emulator with fake test data
// ============================================================
// Run this AFTER starting emulators to get realistic test data.
//
// HOW TO USE:
//   1. Start emulators:  npm run emulators  (from project root)
//   2. In another terminal:  npx ts-node backend/scripts/seed.ts

// Tell Firebase to connect to the EMULATOR (not real Firebase)
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8081";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.PUBSUB_EMULATOR_HOST = "127.0.0.1:8085";

import * as admin from "firebase-admin";

// Initialize Firebase Admin for emulator
admin.initializeApp({
  projectId: "smart-volunteer-coord",
});

const db = admin.firestore();

// ============================================================
// SAMPLE DATA — Based on realistic Indian NGO scenarios
// ============================================================

const ORGANIZATIONS = [
  {
    id: "org-hope-foundation",
    name: "Hope Foundation",
    type: "ngo",
    zones: ["ward-42", "ward-43", "ward-44"],
    contactEmail: "admin@hopefoundation.org",
    contactPhone: "+919876543210",
    adminUserId: "admin-user-001",
    isVerified: true,
  },
  {
    id: "org-seva-trust",
    name: "Seva Trust",
    type: "ngo",
    zones: ["ward-10", "ward-11", "ward-12"],
    contactEmail: "info@sevatrust.org",
    contactPhone: "+919876543211",
    adminUserId: "admin-user-002",
    isVerified: true,
  },
  {
    id: "org-green-earth",
    name: "Green Earth Society",
    type: "social_group",
    zones: ["ward-20", "ward-21"],
    contactEmail: "hello@greenearth.in",
    contactPhone: "+919876543212",
    adminUserId: "admin-user-003",
    isVerified: true,
  },
];

// Helper to create geohash (simplified version for seed data)
function simpleGeohash(lat: number, lng: number): string {
  // Basic geohash — enough for testing
  const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";
  let hash = "";
  let minLat = -90, maxLat = 90;
  let minLng = -180, maxLng = 180;
  let isEven = true;
  let bit = 0;
  let ch = 0;

  while (hash.length < 9) {
    if (isEven) {
      const mid = (minLng + maxLng) / 2;
      if (lng >= mid) { ch = ch | (1 << (4 - bit)); minLng = mid; } else { maxLng = mid; }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) { ch = ch | (1 << (4 - bit)); minLat = mid; } else { maxLat = mid; }
    }
    isEven = !isEven;
    if (bit < 4) { bit++; } else { hash += BASE32[ch]; bit = 0; ch = 0; }
  }
  return hash;
}

// Volunteers — spread across Bangalore area
const VOLUNTEERS = [
  {
    id: "vol-001",
    name: "Rahul Sharma",
    email: "rahul.sharma@gmail.com",
    phone: "+919900112233",
    location: { latitude: 12.9716, longitude: 77.5946 },
    skills: ["medical", "first_aid", "awareness"],
    availability: "weekends",
    availableHours: 10,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 12,
    rating: 4.5,
  },
  {
    id: "vol-002",
    name: "Priya Nair",
    email: "priya.nair@gmail.com",
    phone: "+919900112234",
    location: { latitude: 12.9352, longitude: 77.6245 },
    skills: ["teaching", "mentoring", "counseling"],
    availability: "flexible",
    availableHours: 15,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 8,
    rating: 4.8,
  },
  {
    id: "vol-003",
    name: "Amit Patel",
    email: "amit.patel@gmail.com",
    phone: "+919900112235",
    location: { latitude: 12.9850, longitude: 77.6050 },
    skills: ["logistics", "driving", "food_distribution"],
    availability: "full_time",
    availableHours: 40,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 25,
    rating: 4.2,
  },
  {
    id: "vol-004",
    name: "Sneha Reddy",
    email: "sneha.reddy@gmail.com",
    phone: "+919900112236",
    location: { latitude: 12.9600, longitude: 77.5800 },
    skills: ["medical", "nursing", "blood_donation"],
    availability: "weekdays",
    availableHours: 8,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 18,
    rating: 4.9,
  },
  {
    id: "vol-005",
    name: "Karthik Kumar",
    email: "karthik.k@gmail.com",
    phone: "+919900112237",
    location: { latitude: 12.9500, longitude: 77.5700 },
    skills: ["teaching", "technology", "data_entry"],
    availability: "weekends",
    availableHours: 12,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 5,
    rating: 4.0,
  },
  {
    id: "vol-006",
    name: "Anjali Singh",
    email: "anjali.s@gmail.com",
    phone: "+919900112238",
    location: { latitude: 12.9800, longitude: 77.6100 },
    skills: ["awareness", "sanitation", "environment"],
    availability: "flexible",
    availableHours: 20,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 15,
    rating: 4.6,
  },
  {
    id: "vol-007",
    name: "Deepak Menon",
    email: "deepak.m@gmail.com",
    phone: "+919900112239",
    location: { latitude: 12.9400, longitude: 77.6300 },
    skills: ["logistics", "construction", "disaster_relief"],
    availability: "full_time",
    availableHours: 35,
    status: "active",
    fcmToken: "",
    totalTasksCompleted: 30,
    rating: 4.7,
  },
  {
    id: "vol-008",
    name: "Meera Iyer",
    email: "meera.i@gmail.com",
    phone: "+919900112240",
    location: { latitude: 12.9650, longitude: 77.5900 },
    skills: ["medical", "counseling", "first_aid"],
    availability: "weekends",
    availableHours: 8,
    status: "inactive",
    fcmToken: "",
    totalTasksCompleted: 3,
    rating: 3.8,
  },
];

// Community Needs — realistic scenarios
const NEEDS = [
  {
    id: "need-001",
    title: "Dengue outbreak — Ward 42",
    description: "15 suspected cases reported in Jayanagar 4th Block in last 3 days. Urgent awareness campaign and medical check-ups needed.",
    category: "health",
    subcategory: "disease_outbreak",
    urgencyScore: 9,
    location: { latitude: 12.9250, longitude: 77.5830 },
    zone: "ward-42",
    requiredSkills: ["medical", "awareness"],
    volunteersNeeded: 5,
    volunteersAssigned: 1,
    status: "active",
    reportedBy: "org-hope-foundation",
    sourceType: "field_report",
  },
  {
    id: "need-002",
    title: "Food distribution drive — Block C",
    description: "200 families affected by recent flooding need food packets and clean water supply.",
    category: "food",
    subcategory: "emergency_food",
    urgencyScore: 8,
    location: { latitude: 12.9700, longitude: 77.6000 },
    zone: "ward-43",
    requiredSkills: ["logistics", "food_distribution"],
    volunteersNeeded: 8,
    volunteersAssigned: 2,
    status: "active",
    reportedBy: "org-hope-foundation",
    sourceType: "paper_survey",
  },
  {
    id: "need-003",
    title: "Blood donation camp setup",
    description: "Monthly blood donation camp at City Hospital. Need volunteers for registration, donor care, and logistics.",
    category: "blood_donation",
    subcategory: "blood_camp",
    urgencyScore: 5,
    location: { latitude: 12.9600, longitude: 77.5750 },
    zone: "ward-44",
    requiredSkills: ["blood_donation", "medical", "logistics"],
    volunteersNeeded: 10,
    volunteersAssigned: 0,
    status: "active",
    reportedBy: "org-seva-trust",
    sourceType: "manual_entry",
  },
  {
    id: "need-004",
    title: "After-school tutoring program",
    description: "Government school in Koramangala needs tutors for 50 students (math & science, grades 8-10).",
    category: "education",
    subcategory: "tutoring",
    urgencyScore: 4,
    location: { latitude: 12.9352, longitude: 77.6245 },
    zone: "ward-10",
    requiredSkills: ["teaching", "mentoring"],
    volunteersNeeded: 6,
    volunteersAssigned: 1,
    status: "active",
    reportedBy: "org-seva-trust",
    sourceType: "api_upload",
  },
  {
    id: "need-005",
    title: "Lake cleanup drive — Bellandur",
    description: "Weekly cleanup at Bellandur Lake. Severe pollution reported. Need volunteers for waste collection and awareness.",
    category: "environment",
    subcategory: "cleanup",
    urgencyScore: 6,
    location: { latitude: 12.9340, longitude: 77.6700 },
    zone: "ward-20",
    requiredSkills: ["environment", "sanitation"],
    volunteersNeeded: 15,
    volunteersAssigned: 3,
    status: "active",
    reportedBy: "org-green-earth",
    sourceType: "field_report",
  },
  {
    id: "need-006",
    title: "Flood relief — Majestic area",
    description: "Heavy rains caused flooding. 100+ families displaced. Need immediate shelter and relief material distribution.",
    category: "disaster_relief",
    subcategory: "flood_relief",
    urgencyScore: 10,
    location: { latitude: 12.9770, longitude: 77.5720 },
    zone: "ward-11",
    requiredSkills: ["disaster_relief", "logistics", "first_aid"],
    volunteersNeeded: 20,
    volunteersAssigned: 5,
    status: "in_progress",
    reportedBy: "org-seva-trust",
    sourceType: "whatsapp",
  },
  {
    id: "need-007",
    title: "Sanitation awareness — Slum area",
    description: "Open drainage and waste management issues in slum near Silk Board. Awareness campaign needed.",
    category: "sanitation",
    subcategory: "awareness",
    urgencyScore: 7,
    location: { latitude: 12.9170, longitude: 77.6230 },
    zone: "ward-21",
    requiredSkills: ["awareness", "sanitation"],
    volunteersNeeded: 4,
    volunteersAssigned: 0,
    status: "active",
    reportedBy: "org-green-earth",
    sourceType: "paper_survey",
  },
];

// ============================================================
// SEED FUNCTION
// ============================================================

async function seedDatabase() {
  console.log("🌱 Starting database seed...\n");

  // Seed Organizations
  console.log("📁 Seeding organizations...");
  for (const org of ORGANIZATIONS) {
    const { id, ...data } = org;
    await db.collection("organizations").doc(id).set({
      ...data,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log(`   ✅ ${org.name}`);
  }

  // Seed Volunteers
  console.log("\n👤 Seeding volunteers...");
  for (const vol of VOLUNTEERS) {
    const { id, ...data } = vol;
    await db.collection("volunteers").doc(id).set({
      ...data,
      geohash: simpleGeohash(data.location.latitude, data.location.longitude),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log(`   ✅ ${vol.name} (${vol.skills.join(", ")})`);
  }

  // Seed Needs
  console.log("\n📋 Seeding community needs...");
  for (const need of NEEDS) {
    const { id, ...data } = need;
    await db.collection("needs").doc(id).set({
      ...data,
      geohash: simpleGeohash(data.location.latitude, data.location.longitude),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log(`   ✅ ${need.title} (urgency: ${need.urgencyScore}/10)`);
  }

  // Seed a few tasks
  console.log("\n📝 Seeding sample tasks...");
  const sampleTasks = [
    {
      id: "task-001",
      needId: "need-001",
      volunteerId: "vol-001",
      organizationId: "org-hope-foundation",
      status: "completed",
      assignmentType: "auto",
      outcome: "success",
      feedback: "Conducted health awareness drive successfully",
      assignedAt: admin.firestore.Timestamp.fromDate(new Date("2026-04-01")),
      completedAt: admin.firestore.Timestamp.fromDate(new Date("2026-04-02")),
    },
    {
      id: "task-002",
      needId: "need-002",
      volunteerId: "vol-003",
      organizationId: "org-hope-foundation",
      status: "in_progress",
      assignmentType: "manual",
      assignedAt: admin.firestore.Timestamp.fromDate(new Date("2026-04-08")),
    },
    {
      id: "task-003",
      needId: "need-006",
      volunteerId: "vol-007",
      organizationId: "org-seva-trust",
      status: "assigned",
      assignmentType: "auto",
      assignedAt: admin.firestore.Timestamp.fromDate(new Date("2026-04-09")),
    },
  ];

  for (const task of sampleTasks) {
    const { id, ...data } = task;
    await db.collection("tasks").doc(id).set(data);
    console.log(`   ✅ Task ${id}: vol ${data.volunteerId} → need ${data.needId} (${data.status})`);
  }

  console.log(`
  ╔══════════════════════════════════════════════════╗
  ║            🌱 Seed complete!                    ║
  ╠══════════════════════════════════════════════════╣
  ║  Created:                                       ║
  ║    ${ORGANIZATIONS.length} organizations                           ║
  ║    ${VOLUNTEERS.length} volunteers                                ║
  ║    ${NEEDS.length} community needs                            ║
  ║    ${sampleTasks.length} sample tasks                              ║
  ║                                                  ║
  ║  View data at: http://127.0.0.1:4000/firestore  ║
  ╚══════════════════════════════════════════════════╝
  `);

  process.exit(0);
}

// Run it!
seedDatabase().catch((error) => {
  console.error("❌ Seed failed:", error);
  process.exit(1);
});
