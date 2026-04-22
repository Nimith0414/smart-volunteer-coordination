// ============================================================
// NEEDS SERVICE — Manages community needs reported by NGOs
// ============================================================
//
// WHAT THIS DOES:
// Think of "needs" as problems that need volunteers:
//   - "Dengue outbreak in Ward 42 — need medical volunteers"
//   - "Food shortage in Block C — need delivery volunteers"
//   - "Blood donation camp — need 50 donors"
//
// This service stores, retrieves, and provides data for:
//   1. The need listing in the Flutter app
//   2. Heat map visualization (showing where problems are concentrated)
//   3. The matching engine (to know what skills/location is needed)

import express from "express";
import cors from "cors";
import { v4 as uuidv4 } from "uuid";

import {
  initializeFirebase,
  getFirestore,
  createDocument,
  getDocument,
  updateDocument,
  queryDocuments,
  queryNearby,
  createGeohash,
  COLLECTIONS,
  publishMessage,
  TOPICS,
  authenticateUser,
  requireRole,
  AuthenticatedRequest,
  Need,
  NeedCategory,
  NeedIdentifiedMessage,
  ApiResponse,
  PaginatedResponse,
  HeatmapDataPoint,
} from "@svc/shared";

// Initialize Firebase
initializeFirebase();

const app = express();
app.use(cors());
app.use(express.json());

// Valid categories (same as defined in types.ts)
const VALID_CATEGORIES: NeedCategory[] = [
  "health", "education", "food", "shelter",
  "disaster_relief", "sanitation", "blood_donation",
  "environment", "other",
];

// ============================================================
// ROUTES
// ============================================================

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "healthy", service: "needs-service", timestamp: new Date().toISOString() });
});

// ---------- POST /needs — Report a new community need ----------
// Called by NGO admins or field workers when they discover a need
app.post("/needs", authenticateUser, requireRole("admin", "field_worker"), async (req: AuthenticatedRequest, res) => {
  try {
    const {
      title, description, category, subcategory,
      urgencyScore, location, zone,
      requiredSkills, volunteersNeeded, sourceType, rawDataRef,
    } = req.body;

    // Validate required fields
    if (!title || !category || !location?.latitude || !location?.longitude) {
      res.status(400).json({
        success: false,
        error: "Missing required fields: title, category, location (with latitude, longitude)",
      } as ApiResponse);
      return;
    }

    if (!VALID_CATEGORIES.includes(category)) {
      res.status(400).json({
        success: false,
        error: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(", ")}`,
      } as ApiResponse);
      return;
    }

    // Validate urgency score (1-10)
    const urgency = Math.min(10, Math.max(1, urgencyScore || 5));

    const needId = uuidv4();

    const needData: Omit<Need, "id" | "createdAt" | "updatedAt"> = {
      title,
      description: description || "",
      category,
      subcategory: subcategory || "",
      urgencyScore: urgency,
      location: {
        latitude: location.latitude,
        longitude: location.longitude,
      },
      geohash: createGeohash(location),
      zone: zone || "unknown",
      requiredSkills: requiredSkills || [],
      volunteersNeeded: volunteersNeeded || 1,
      volunteersAssigned: 0,
      status: "active",
      reportedBy: req.user!.uid,
      sourceType: sourceType || "manual_entry",
      rawDataRef: rawDataRef || undefined,
    };

    await createDocument(
      COLLECTIONS.NEEDS,
      needData as unknown as Record<string, unknown>,
      needId
    );

    // 🔔 Publish to Pub/Sub → triggers the matching engine!
    // "Hey system, a new need was identified — go find volunteers for it"
    const message: NeedIdentifiedMessage = {
      needId,
      category,
      urgencyScore: urgency,
      location: { latitude: location.latitude, longitude: location.longitude },
      requiredSkills: requiredSkills || [],
      volunteersNeeded: volunteersNeeded || 1,
    };

    try {
      await publishMessage(TOPICS.NEED_IDENTIFIED, message as unknown as Record<string, unknown>);
    } catch (pubsubError) {
      // Don't fail the request if Pub/Sub is down — the need is already saved
      console.warn("⚠️  Could not publish to Pub/Sub:", (pubsubError as Error).message);
    }

    res.status(201).json({
      success: true,
      data: { id: needId, ...needData },
      message: urgency >= 8
        ? "🚨 HIGH URGENCY need created — auto-matching triggered"
        : "Need created successfully — matching will be triggered",
    } as ApiResponse);

    console.log(`✅ Need created: "${title}" (urgency: ${urgency}/10, id: ${needId})`);
  } catch (error) {
    console.error("❌ Create need error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to create need",
    } as ApiResponse);
  }
});

// ---------- GET /needs/:id — Get a specific need ----------
app.get("/needs/:id", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const need = await getDocument<Need>(COLLECTIONS.NEEDS, req.params.id as string);

    if (!need) {
      res.status(404).json({ success: false, error: "Need not found" } as ApiResponse);
      return;
    }

    res.json({ success: true, data: need } as ApiResponse);
  } catch (error) {
    console.error("❌ Get need error:", error);
    res.status(500).json({ success: false, error: "Failed to get need" } as ApiResponse);
  }
});

// ---------- PUT /needs/:id — Update a need ----------
app.put("/needs/:id", authenticateUser, requireRole("admin"), async (req: AuthenticatedRequest, res) => {
  try {
    const existing = await getDocument<Need>(COLLECTIONS.NEEDS, req.params.id as string);
    if (!existing) {
      res.status(404).json({ success: false, error: "Need not found" } as ApiResponse);
      return;
    }

    const updates: Record<string, unknown> = {};
    const allowedFields = [
      "title", "description", "category", "subcategory",
      "urgencyScore", "zone", "requiredSkills",
      "volunteersNeeded", "status",
    ];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    // Recalculate geohash if location changed
    if (req.body.location?.latitude && req.body.location?.longitude) {
      updates.location = req.body.location;
      updates.geohash = createGeohash(req.body.location);
    }

    // Clamp urgency score
    if (updates.urgencyScore) {
      updates.urgencyScore = Math.min(10, Math.max(1, updates.urgencyScore as number));
    }

    await updateDocument(COLLECTIONS.NEEDS, req.params.id as string, updates);

    res.json({
      success: true,
      message: "Need updated successfully",
      data: { id: req.params.id, ...updates },
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Update need error:", error);
    res.status(500).json({ success: false, error: "Failed to update need" } as ApiResponse);
  }
});

// ---------- PATCH /needs/:id/urgency — Update urgency score ----------
// Called by the ML pipeline when it recalculates urgency from new data
app.patch("/needs/:id/urgency", authenticateUser, requireRole("admin"), async (req: AuthenticatedRequest, res) => {
  try {
    const { urgencyScore } = req.body;
    if (typeof urgencyScore !== "number" || urgencyScore < 1 || urgencyScore > 10) {
      res.status(400).json({
        success: false,
        error: "urgencyScore must be a number between 1 and 10",
      } as ApiResponse);
      return;
    }

    await updateDocument(COLLECTIONS.NEEDS, req.params.id as string, {
      urgencyScore: Math.round(urgencyScore),
    });

    res.json({
      success: true,
      message: `Urgency updated to ${Math.round(urgencyScore)}/10`,
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Urgency update error:", error);
    res.status(500).json({ success: false, error: "Failed to update urgency" } as ApiResponse);
  }
});

// ---------- GET /needs — List needs with filters ----------
app.get("/needs", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { zone, category, status, minUrgency, page = "1", limit = "20" } = req.query;
    const limitNum = Math.min(parseInt(limit as string) || 20, 100);

    const filters: Array<{ field: string; operator: FirebaseFirestore.WhereFilterOp; value: unknown }> = [];

    if (zone) filters.push({ field: "zone", operator: "==", value: zone });
    if (category) filters.push({ field: "category", operator: "==", value: category });
    if (status) {
      filters.push({ field: "status", operator: "==", value: status });
    } else {
      // Default: only show active needs
      filters.push({ field: "status", operator: "in", value: ["active", "in_progress"] });
    }

    const needs = await queryDocuments<Need>(
      COLLECTIONS.NEEDS,
      filters,
      limitNum,
      { field: "urgencyScore", direction: "desc" } // Most urgent first
    );

    // Filter by minimum urgency (post-query because Firestore
    // can't combine inequality + orderBy on different fields easily)
    let filtered = needs;
    if (minUrgency) {
      const minUrg = parseInt(minUrgency as string);
      filtered = needs.filter((n) => n.urgencyScore >= minUrg);
    }

    res.json({
      success: true,
      data: filtered,
      total: filtered.length,
      page: parseInt(page as string),
      pageSize: limitNum,
      hasMore: needs.length === limitNum,
    } as PaginatedResponse<Need>);
  } catch (error) {
    console.error("❌ List needs error:", error);
    res.status(500).json({ success: false, error: "Failed to list needs" } as ApiResponse);
  }
});

// ---------- GET /needs/heatmap/data — Data for heat map visualization ----------
// This is what the Flutter app's heat map calls to get all the dots on the map!
// Returns location + urgency weight so the map can show colors/intensity
app.get("/needs/heatmap/data", authenticateUser, async (_req: AuthenticatedRequest, res) => {
  try {
    // Get all active needs (no urgency filter — heatmap shows everything)
    const needs = await queryDocuments<Need>(
      COLLECTIONS.NEEDS,
      [{ field: "status", operator: "in", value: ["active", "in_progress"] }],
      500 // Get up to 500 for the map
    );

    // Convert to heatmap data points
    const heatmapData: HeatmapDataPoint[] = needs.map((need) => ({
      lat: need.location.latitude,
      lng: need.location.longitude,
      weight: need.urgencyScore, // Higher urgency = brighter on map
      category: need.category,
      zone: need.zone,
      needCount: 1,
    }));

    // Also aggregate by zone for zone-level summary
    const zoneSummary: Record<string, {
      totalNeeds: number;
      avgUrgency: number;
      categories: Record<string, number>;
    }> = {};

    for (const need of needs) {
      if (!zoneSummary[need.zone]) {
        zoneSummary[need.zone] = {
          totalNeeds: 0,
          avgUrgency: 0,
          categories: {},
        };
      }
      const zone = zoneSummary[need.zone];
      zone.totalNeeds++;
      zone.avgUrgency =
        (zone.avgUrgency * (zone.totalNeeds - 1) + need.urgencyScore) / zone.totalNeeds;
      zone.categories[need.category] = (zone.categories[need.category] || 0) + 1;
    }

    res.json({
      success: true,
      data: {
        points: heatmapData,
        zoneSummary,
        totalActiveNeeds: needs.length,
      },
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Heatmap data error:", error);
    res.status(500).json({ success: false, error: "Failed to get heatmap data" } as ApiResponse);
  }
});

// ---------- GET /needs/stats/summary — Dashboard statistics ----------
app.get("/needs/stats/summary", authenticateUser, requireRole("admin"), async (_req: AuthenticatedRequest, res) => {
  try {
    const db = getFirestore();
    const needsRef = db.collection(COLLECTIONS.NEEDS);

    // Get counts by status
    const [activeSnap, resolvedSnap, totalSnap] = await Promise.all([
      needsRef.where("status", "in", ["active", "in_progress"]).count().get(),
      needsRef.where("status", "==", "resolved").count().get(),
      needsRef.count().get(),
    ]);

    // Get high-urgency count (score >= 8)
    const criticalSnap = await needsRef
      .where("status", "in", ["active", "in_progress"])
      .where("urgencyScore", ">=", 8)
      .count()
      .get();

    res.json({
      success: true,
      data: {
        total: totalSnap.data().count,
        active: activeSnap.data().count,
        resolved: resolvedSnap.data().count,
        critical: criticalSnap.data().count,
      },
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Stats error:", error);
    res.status(500).json({ success: false, error: "Failed to get need stats" } as ApiResponse);
  }
});

// ============================================================
// START THE SERVER
// ============================================================
const PORT = parseInt(process.env.PORT || "8082");

app.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════════╗
  ║    📋 Needs Service running on port ${PORT}        ║
  ╠══════════════════════════════════════════════════╣
  ║  Endpoints:                                     ║
  ║    GET  /health              → Health check     ║
  ║    POST /needs               → Create need      ║
  ║    GET  /needs               → List needs       ║
  ║    GET  /needs/:id           → Get need         ║
  ║    PUT  /needs/:id           → Update need      ║
  ║    PATCH /needs/:id/urgency  → Update urgency   ║
  ║    GET  /needs/heatmap/data  → Heatmap data     ║
  ║    GET  /needs/stats/summary → Dashboard stats  ║
  ╚══════════════════════════════════════════════════╝
  `);
});

export default app;
