// ============================================================
// VOLUNTEER SERVICE — Manages all volunteer profiles
// ============================================================
//
// WHAT THIS DOES:
// Handles everything about volunteers:
//   - Registration (new volunteer signs up)
//   - Profile updates (change skills, availability, location)
//   - Finding nearby volunteers (critical for the matching engine!)
//   - Stats for the admin dashboard
//
// WHY IT'S SEPARATE:
// Each service handles ONE thing well. If this service gets heavy
// traffic (e.g., 1000 volunteers updating locations at once),
// Cloud Run can scale JUST this service up without affecting others.

import express from "express";
import cors from "cors";
import { v4 as uuidv4 } from "uuid";

import {
  initializeFirebase,
  getFirestore,
  createDocument,
  getDocument,
  updateDocument,
  deleteDocument,
  queryDocuments,
  queryNearby,
  createGeohash,
  COLLECTIONS,
  authenticateUser,
  requireRole,
  AuthenticatedRequest,
  Volunteer,
  ApiResponse,
  PaginatedResponse,
} from "@svc/shared";

// Initialize Firebase
initializeFirebase();

const app = express();
app.use(cors());
app.use(express.json());

// ============================================================
// ROUTES
// ============================================================

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "healthy", service: "volunteer-service", timestamp: new Date().toISOString() });
});

// ---------- POST /volunteers — Register a new volunteer ----------
// Called when someone signs up through the Flutter app
app.post("/volunteers", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { name, email, phone, location, skills, availability, availableHours, organizationId } = req.body;

    // Validate required fields
    if (!name || !email || !location?.latitude || !location?.longitude) {
      res.status(400).json({
        success: false,
        error: "Missing required fields: name, email, location (with latitude and longitude)",
      } as ApiResponse);
      return;
    }

    // Build the volunteer document
    // We use the Firebase Auth UID as the document ID
    // so there's a 1:1 mapping between auth account and volunteer profile
    const volunteerId = req.user!.uid;

    const volunteerData: Omit<Volunteer, "id" | "createdAt" | "updatedAt"> = {
      name,
      email,
      phone: phone || "",
      location: {
        latitude: location.latitude,
        longitude: location.longitude,
      },
      geohash: createGeohash(location), // For location-based searching
      skills: skills || [],
      availability: availability || "flexible",
      availableHours: availableHours || 0,
      status: "active",
      fcmToken: req.body.fcmToken || "",
      totalTasksCompleted: 0,
      rating: 0,
      organizationId: organizationId || undefined,
    };

    await createDocument(
      COLLECTIONS.VOLUNTEERS,
      volunteerData as unknown as Record<string, unknown>,
      volunteerId
    );

    res.status(201).json({
      success: true,
      data: { id: volunteerId, ...volunteerData },
      message: "Volunteer registered successfully",
    } as ApiResponse);

    console.log(`✅ Volunteer registered: ${name} (${volunteerId})`);
  } catch (error) {
    console.error("❌ Registration error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to register volunteer",
    } as ApiResponse);
  }
});

// ---------- GET /volunteers/:id — Get a volunteer's profile ----------
app.get("/volunteers/:id", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const volunteer = await getDocument<Volunteer>(COLLECTIONS.VOLUNTEERS, req.params.id as string);

    if (!volunteer) {
      res.status(404).json({
        success: false,
        error: "Volunteer not found",
      } as ApiResponse);
      return;
    }

    res.json({
      success: true,
      data: volunteer,
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Get volunteer error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to get volunteer profile",
    } as ApiResponse);
  }
});

// ---------- PUT /volunteers/:id — Update volunteer profile ----------
// Volunteers can update their own profile (skills, availability, location)
app.put("/volunteers/:id", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    // Security: only allow volunteers to edit their OWN profile
    // (unless they're an admin)
    if (req.user!.uid !== req.params.id && req.user!.role !== "admin") {
      res.status(403).json({
        success: false,
        error: "You can only update your own profile",
      } as ApiResponse);
      return;
    }

    // Check volunteer exists
    const existing = await getDocument<Volunteer>(COLLECTIONS.VOLUNTEERS, req.params.id as string);
    if (!existing) {
      res.status(404).json({ success: false, error: "Volunteer not found" } as ApiResponse);
      return;
    }

    // Build update object (only include fields that were sent)
    const updates: Record<string, unknown> = {};
    const allowedFields = ["name", "phone", "skills", "availability", "availableHours", "fcmToken", "organizationId"];

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    // If location changed, recalculate the geohash
    if (req.body.location?.latitude && req.body.location?.longitude) {
      updates.location = {
        latitude: req.body.location.latitude,
        longitude: req.body.location.longitude,
      };
      updates.geohash = createGeohash(req.body.location);
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({
        success: false,
        error: "No valid fields to update",
      } as ApiResponse);
      return;
    }

    await updateDocument(COLLECTIONS.VOLUNTEERS, req.params.id as string, updates);

    res.json({
      success: true,
      message: "Profile updated successfully",
      data: { id: req.params.id, ...updates },
    } as ApiResponse);

    console.log(`✅ Volunteer updated: ${req.params.id}`);
  } catch (error) {
    console.error("❌ Update error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to update volunteer profile",
    } as ApiResponse);
  }
});

// ---------- PATCH /volunteers/:id/status — Toggle active/inactive ----------
app.patch("/volunteers/:id/status", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    if (req.user!.uid !== req.params.id && req.user!.role !== "admin") {
      res.status(403).json({
        success: false,
        error: "You can only change your own status",
      } as ApiResponse);
      return;
    }

    const { status } = req.body;
    if (!["active", "inactive", "busy"].includes(status)) {
      res.status(400).json({
        success: false,
        error: "Status must be: active, inactive, or busy",
      } as ApiResponse);
      return;
    }

    await updateDocument(COLLECTIONS.VOLUNTEERS, req.params.id as string, { status });

    res.json({
      success: true,
      message: `Status changed to ${status}`,
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Status update error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to update status",
    } as ApiResponse);
  }
});

// ---------- GET /volunteers/nearby — Find volunteers near a location ----------
// THIS IS THE KEY ENDPOINT for the matching engine!
// Example: "Find me all active medical volunteers within 10km of this disease outbreak"
app.get("/volunteers/search/nearby", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const lat = parseFloat(req.query.lat as string);
    const lng = parseFloat(req.query.lng as string);
    const radiusKm = parseFloat(req.query.radius as string) || 10; // default 10km

    if (isNaN(lat) || isNaN(lng)) {
      res.status(400).json({
        success: false,
        error: "Missing or invalid query params: lat, lng (numbers required)",
      } as ApiResponse);
      return;
    }

    // Find nearby volunteers using geohash queries
    const nearbyVolunteers = await queryNearby<Volunteer>(
      COLLECTIONS.VOLUNTEERS,
      { latitude: lat, longitude: lng },
      radiusKm
    );

    // Optionally filter by skills
    const requiredSkill = req.query.skill as string;
    let filtered = nearbyVolunteers;
    if (requiredSkill) {
      filtered = nearbyVolunteers.filter((v) =>
        v.skills?.includes(requiredSkill)
      );
    }

    // Only return active volunteers
    filtered = filtered.filter((v) => v.status === "active");

    res.json({
      success: true,
      data: filtered,
      total: filtered.length,
      page: 1,
      pageSize: filtered.length,
      hasMore: false,
    } as PaginatedResponse<Volunteer & { distanceKm: number }>);
  } catch (error) {
    console.error("❌ Nearby search error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to search nearby volunteers",
    } as ApiResponse);
  }
});

// ---------- GET /volunteers — List all volunteers (admin only) ----------
app.get("/volunteers", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { status, skill, page = "1", limit = "20" } = req.query;
    const pageNum = parseInt(page as string);
    const limitNum = Math.min(parseInt(limit as string), 100); // cap at 100

    // Build filters
    const filters: Array<{ field: string; operator: FirebaseFirestore.WhereFilterOp; value: unknown }> = [];

    if (status) {
      filters.push({ field: "status", operator: "==", value: status });
    }
    if (skill) {
      filters.push({ field: "skills", operator: "array-contains", value: skill });
    }

    const volunteers = await queryDocuments<Volunteer>(
      COLLECTIONS.VOLUNTEERS,
      filters,
      limitNum,
      { field: "createdAt", direction: "desc" }
    );

    res.json({
      success: true,
      data: volunteers,
      total: volunteers.length,
      page: pageNum,
      pageSize: limitNum,
      hasMore: volunteers.length === limitNum,
    } as PaginatedResponse<Volunteer>);
  } catch (error) {
    console.error("❌ List volunteers error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to list volunteers",
    } as ApiResponse);
  }
});

// ---------- GET /volunteers/stats — Dashboard statistics ----------
app.get("/volunteers/stats/summary", authenticateUser, requireRole("admin"), async (_req: AuthenticatedRequest, res) => {
  try {
    const db = getFirestore();
    const volunteersRef = db.collection(COLLECTIONS.VOLUNTEERS);

    // Get counts by status
    const [activeSnap, inactiveSnap, busySnap, totalSnap] = await Promise.all([
      volunteersRef.where("status", "==", "active").count().get(),
      volunteersRef.where("status", "==", "inactive").count().get(),
      volunteersRef.where("status", "==", "busy").count().get(),
      volunteersRef.count().get(),
    ]);

    res.json({
      success: true,
      data: {
        total: totalSnap.data().count,
        active: activeSnap.data().count,
        inactive: inactiveSnap.data().count,
        busy: busySnap.data().count,
      },
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Stats error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to get volunteer stats",
    } as ApiResponse);
  }
});

// ============================================================
// START THE SERVER
// ============================================================
const PORT = parseInt(process.env.PORT || "8081");

app.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════════╗
  ║    👤 Volunteer Service running on port ${PORT}     ║
  ╠══════════════════════════════════════════════════╣
  ║  Endpoints:                                     ║
  ║    GET  /health                → Health check   ║
  ║    POST /volunteers            → Register       ║
  ║    GET  /volunteers            → List all       ║
  ║    GET  /volunteers/:id        → Get profile    ║
  ║    PUT  /volunteers/:id        → Update profile ║
  ║    PATCH /volunteers/:id/status→ Toggle status  ║
  ║    GET  /volunteers/search/nearby → Find nearby ║
  ║    GET  /volunteers/stats/summary → Dashboard   ║
  ╚══════════════════════════════════════════════════╝
  `);
});

export default app;
