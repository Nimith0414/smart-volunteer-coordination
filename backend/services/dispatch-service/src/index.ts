// ============================================================
// DISPATCH SERVICE — The Decision Maker
// ============================================================
//
// WHAT THIS DOES:
// This is the "brain" of task assignment. When a need is identified,
// this service decides WHO should be assigned to it.
//
// THE DECISION FLOW:
//   1. A need comes in (e.g., "Dengue outbreak in Ward 42")
//   2. Find nearby volunteers with the right skills
//   3. Rank them by: proximity + skills match + availability + rating
//   4. IF urgency >= 8 (critical): AUTO-ASSIGN the best volunteer
//      IF urgency < 8: Create a suggestion list for the NGO admin
//   5. Send push notification to the assigned volunteer
//   6. Track the task status until completion
//
// This is what makes the system "smart" instead of a "simple listing platform"

import express from "express";
import cors from "cors";
import { v4 as uuidv4 } from "uuid";
import * as admin from "firebase-admin";

import {
  initializeFirebase,
  getFirestore,
  createDocument,
  getDocument,
  updateDocument,
  queryDocuments,
  queryNearby,
  COLLECTIONS,
  publishMessage,
  TOPICS,
  parsePubSubMessage,
  authenticateUser,
  requireRole,
  AuthenticatedRequest,
  Task,
  Need,
  Volunteer,
  NeedIdentifiedMessage,
  TaskAssignedMessage,
  TaskCompletedMessage,
  ApiResponse,
  PaginatedResponse,
} from "@svc/shared";

// Initialize Firebase
initializeFirebase();

const app = express();
app.use(cors());
app.use(express.json());

// ============================================================
// SMART MATCHING LOGIC
// ============================================================

/**
 * Calculates a match score between a volunteer and a need.
 * Higher score = better match.
 *
 * SCORING FORMULA (out of 100):
 *   - Skill match:    40 points max (most important!)
 *   - Proximity:      30 points max (closer = better)
 *   - Availability:   15 points max
 *   - Rating:         15 points max (track record)
 */
function calculateMatchScore(
  volunteer: Volunteer & { distanceKm: number },
  need: Need
): number {
  let score = 0;

  // --- Skill Match (0-40 points) ---
  // How many required skills does this volunteer have?
  if (need.requiredSkills.length > 0) {
    const matchingSkills = need.requiredSkills.filter((skill) =>
      volunteer.skills.includes(skill)
    );
    const skillRatio = matchingSkills.length / need.requiredSkills.length;
    score += skillRatio * 40;
  } else {
    // No specific skills required — give full points
    score += 40;
  }

  // --- Proximity (0-30 points) ---
  // Within 1km = 30 pts, within 5km = 20 pts, within 10km = 10 pts, further = 5 pts
  if (volunteer.distanceKm <= 1) {
    score += 30;
  } else if (volunteer.distanceKm <= 5) {
    score += 20 + (1 - (volunteer.distanceKm - 1) / 4) * 10;
  } else if (volunteer.distanceKm <= 10) {
    score += 10 + (1 - (volunteer.distanceKm - 5) / 5) * 10;
  } else {
    score += Math.max(0, 5 - (volunteer.distanceKm - 10) / 10);
  }

  // --- Availability (0-15 points) ---
  if (volunteer.availability === "full_time") score += 15;
  else if (volunteer.availability === "flexible") score += 12;
  else if (volunteer.availability === "weekends") score += 8;
  else if (volunteer.availability === "weekdays") score += 8;

  // --- Rating (0-15 points) ---
  // rating is 0-5, so multiply by 3
  score += (volunteer.rating || 0) * 3;

  return Math.round(score * 100) / 100;
}

/**
 * Finds and ranks the best volunteers for a given need.
 * This is the CORE of the smart matching system.
 */
async function findBestVolunteers(
  need: Need,
  maxResults: number = 10
): Promise<Array<Volunteer & { distanceKm: number; matchScore: number }>> {
  // Step 1: Find nearby active volunteers (within 20km)
  const nearby = await queryNearby<Volunteer>(
    COLLECTIONS.VOLUNTEERS,
    need.location,
    20 // 20km radius
  );

  // Step 2: Filter to only active volunteers
  const active = nearby.filter((v) => v.status === "active");

  // Step 3: Score each volunteer
  const scored = active.map((volunteer) => ({
    ...volunteer,
    matchScore: calculateMatchScore(volunteer, need),
  }));

  // Step 4: Sort by score (highest first) and take top N
  scored.sort((a, b) => b.matchScore - a.matchScore);
  return scored.slice(0, maxResults);
}

// ============================================================
// ROUTES
// ============================================================

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "healthy", service: "dispatch-service", timestamp: new Date().toISOString() });
});

// ---------- POST /dispatch — Trigger dispatch for a need ----------
// This is the main endpoint that kicks off the matching process
app.post("/dispatch", authenticateUser, requireRole("admin"), async (req: AuthenticatedRequest, res) => {
  try {
    const { needId } = req.body;

    if (!needId) {
      res.status(400).json({
        success: false,
        error: "Missing required field: needId",
      } as ApiResponse);
      return;
    }

    // Get the need
    const need = await getDocument<Need>(COLLECTIONS.NEEDS, needId);
    if (!need) {
      res.status(404).json({ success: false, error: "Need not found" } as ApiResponse);
      return;
    }

    if (need.status === "resolved" || need.status === "closed") {
      res.status(400).json({
        success: false,
        error: "Cannot dispatch for a resolved/closed need",
      } as ApiResponse);
      return;
    }

    // Find best volunteers
    const rankedVolunteers = await findBestVolunteers(need);

    if (rankedVolunteers.length === 0) {
      res.status(200).json({
        success: true,
        data: {
          message: "No available volunteers found within 20km",
          candidates: [],
        },
      } as ApiResponse);
      return;
    }

    // SMART DECISION: Auto-assign for critical needs
    if (need.urgencyScore >= 8) {
      // AUTO-ASSIGN: Take the top volunteer and assign immediately
      const topVolunteer = rankedVolunteers[0];
      const taskId = uuidv4();

      const taskData: Omit<Task, "id"> = {
        needId: need.id,
        volunteerId: topVolunteer.id,
        organizationId: need.reportedBy,
        status: "assigned",
        assignmentType: "auto",
        assignedAt: new Date(),
      };

      await createDocument(COLLECTIONS.TASKS, taskData as unknown as Record<string, unknown>, taskId);

      // Update volunteer status to busy
      await updateDocument(COLLECTIONS.VOLUNTEERS, topVolunteer.id, { status: "busy" });

      // Update need's assigned count
      await updateDocument(COLLECTIONS.NEEDS, needId, {
        volunteersAssigned: (need.volunteersAssigned || 0) + 1,
        status: "in_progress",
      });

      // Publish task-assigned event (for notifications)
      const taskMessage: TaskAssignedMessage = {
        taskId,
        needId: need.id,
        volunteerId: topVolunteer.id,
        volunteerFcmToken: topVolunteer.fcmToken || "",
        needTitle: need.title,
        urgencyScore: need.urgencyScore,
      };

      try {
        await publishMessage(TOPICS.TASK_ASSIGNED, taskMessage as unknown as Record<string, unknown>);
      } catch (e) {
        console.warn("⚠️  Could not publish task-assigned:", (e as Error).message);
      }

      // Send FCM push notification
      if (topVolunteer.fcmToken) {
        try {
          await admin.messaging().send({
            token: topVolunteer.fcmToken,
            notification: {
              title: "🚨 Urgent Task Assigned",
              body: `You've been assigned to: ${need.title}. Urgency: ${need.urgencyScore}/10`,
            },
            data: {
              taskId,
              needId: need.id,
              type: "task_assigned",
            },
          });
        } catch (fcmError) {
          console.warn("⚠️  FCM notification failed:", (fcmError as Error).message);
        }
      }

      res.status(201).json({
        success: true,
        data: {
          taskId,
          assignmentType: "auto",
          assignedVolunteer: {
            id: topVolunteer.id,
            name: topVolunteer.name,
            matchScore: topVolunteer.matchScore,
            distanceKm: topVolunteer.distanceKm,
          },
          otherCandidates: rankedVolunteers.slice(1, 5).map((v) => ({
            id: v.id,
            name: v.name,
            matchScore: v.matchScore,
            distanceKm: v.distanceKm,
          })),
        },
        message: `🚨 AUTO-ASSIGNED: ${topVolunteer.name} (score: ${topVolunteer.matchScore}/100)`,
      } as ApiResponse);

      console.log(`🚨 Auto-dispatched: ${topVolunteer.name} → "${need.title}" (score: ${topVolunteer.matchScore})`);
    } else {
      // MANUAL MODE: Return ranked list for admin to choose
      res.json({
        success: true,
        data: {
          assignmentType: "manual",
          candidates: rankedVolunteers.map((v) => ({
            id: v.id,
            name: v.name,
            skills: v.skills,
            matchScore: v.matchScore,
            distanceKm: v.distanceKm,
            availability: v.availability,
            rating: v.rating,
            totalTasksCompleted: v.totalTasksCompleted,
          })),
        },
        message: `Found ${rankedVolunteers.length} candidates. Choose one to assign.`,
      } as ApiResponse);
    }
  } catch (error) {
    console.error("❌ Dispatch error:", error);
    res.status(500).json({ success: false, error: "Failed to dispatch" } as ApiResponse);
  }
});

// ---------- POST /dispatch/assign — Manually assign a volunteer ----------
// Used when admin picks from the candidate list (urgency < 8)
app.post("/dispatch/assign", authenticateUser, requireRole("admin"), async (req: AuthenticatedRequest, res) => {
  try {
    const { needId, volunteerId } = req.body;

    if (!needId || !volunteerId) {
      res.status(400).json({
        success: false,
        error: "Missing required fields: needId, volunteerId",
      } as ApiResponse);
      return;
    }

    // Verify both exist
    const [need, volunteer] = await Promise.all([
      getDocument<Need>(COLLECTIONS.NEEDS, needId),
      getDocument<Volunteer>(COLLECTIONS.VOLUNTEERS, volunteerId),
    ]);

    if (!need) { res.status(404).json({ success: false, error: "Need not found" } as ApiResponse); return; }
    if (!volunteer) { res.status(404).json({ success: false, error: "Volunteer not found" } as ApiResponse); return; }

    const taskId = uuidv4();

    const taskData: Omit<Task, "id"> = {
      needId,
      volunteerId,
      organizationId: need.reportedBy,
      status: "assigned",
      assignmentType: "manual",
      assignedAt: new Date(),
    };

    await createDocument(COLLECTIONS.TASKS, taskData as unknown as Record<string, unknown>, taskId);
    await updateDocument(COLLECTIONS.VOLUNTEERS, volunteerId, { status: "busy" });
    await updateDocument(COLLECTIONS.NEEDS, needId, {
      volunteersAssigned: (need.volunteersAssigned || 0) + 1,
      status: "in_progress",
    });

    // Send notification
    if (volunteer.fcmToken) {
      try {
        await admin.messaging().send({
          token: volunteer.fcmToken,
          notification: {
            title: "📋 New Task Assigned",
            body: `You've been assigned to: ${need.title}`,
          },
          data: { taskId, needId, type: "task_assigned" },
        });
      } catch (fcmError) {
        console.warn("⚠️  FCM failed:", (fcmError as Error).message);
      }
    }

    res.status(201).json({
      success: true,
      data: { taskId, needId, volunteerId },
      message: `Assigned ${volunteer.name} to "${need.title}"`,
    } as ApiResponse);

    console.log(`✅ Manually assigned: ${volunteer.name} → "${need.title}"`);
  } catch (error) {
    console.error("❌ Assignment error:", error);
    res.status(500).json({ success: false, error: "Failed to assign" } as ApiResponse);
  }
});

// ---------- GET /tasks/:id — Get task details ----------
app.get("/tasks/:id", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const task = await getDocument<Task>(COLLECTIONS.TASKS, req.params.id as string);
    if (!task) {
      res.status(404).json({ success: false, error: "Task not found" } as ApiResponse);
      return;
    }

    // Security: only assigned volunteer or admin can see
    if (task.volunteerId !== req.user!.uid && req.user!.role !== "admin") {
      res.status(403).json({ success: false, error: "Access denied" } as ApiResponse);
      return;
    }

    res.json({ success: true, data: task } as ApiResponse);
  } catch (error) {
    console.error("❌ Get task error:", error);
    res.status(500).json({ success: false, error: "Failed to get task" } as ApiResponse);
  }
});

// ---------- PATCH /tasks/:id/status — Update task status ----------
// Volunteer accepts, starts, or completes a task
app.patch("/tasks/:id/status", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ["accepted", "in_progress", "completed", "cancelled"];

    if (!validStatuses.includes(status)) {
      res.status(400).json({
        success: false,
        error: `Status must be one of: ${validStatuses.join(", ")}`,
      } as ApiResponse);
      return;
    }

    const task = await getDocument<Task>(COLLECTIONS.TASKS, req.params.id as string);
    if (!task) {
      res.status(404).json({ success: false, error: "Task not found" } as ApiResponse);
      return;
    }

    // Security check
    if (task.volunteerId !== req.user!.uid && req.user!.role !== "admin") {
      res.status(403).json({ success: false, error: "Access denied" } as ApiResponse);
      return;
    }

    const updates: Record<string, unknown> = { status };
    if (status === "accepted") updates.acceptedAt = new Date();
    if (status === "completed") updates.completedAt = new Date();

    await updateDocument(COLLECTIONS.TASKS, req.params.id as string, updates);

    // If completed, free up the volunteer and update need
    if (status === "completed") {
      await updateDocument(COLLECTIONS.VOLUNTEERS, task.volunteerId, {
        status: "active",
        totalTasksCompleted: admin.firestore.FieldValue.increment(1),
      });
    }

    // If cancelled, free up the volunteer
    if (status === "cancelled") {
      await updateDocument(COLLECTIONS.VOLUNTEERS, task.volunteerId, { status: "active" });
    }

    res.json({
      success: true,
      message: `Task status updated to: ${status}`,
    } as ApiResponse);

    console.log(`📋 Task ${req.params.id} → ${status}`);
  } catch (error) {
    console.error("❌ Status update error:", error);
    res.status(500).json({ success: false, error: "Failed to update task status" } as ApiResponse);
  }
});

// ---------- POST /tasks/:id/feedback — Submit outcome feedback ----------
// After a task is done, submit how it went (for ML model training)
app.post("/tasks/:id/feedback", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { outcome, feedback, volunteerRating } = req.body;

    if (!["success", "partial", "failed"].includes(outcome)) {
      res.status(400).json({
        success: false,
        error: "Outcome must be: success, partial, or failed",
      } as ApiResponse);
      return;
    }

    const task = await getDocument<Task>(COLLECTIONS.TASKS, req.params.id as string);
    if (!task) {
      res.status(404).json({ success: false, error: "Task not found" } as ApiResponse);
      return;
    }

    await updateDocument(COLLECTIONS.TASKS, req.params.id as string, {
      outcome,
      feedback: feedback || "",
    });

    // Update volunteer rating if provided
    if (volunteerRating && typeof volunteerRating === "number") {
      const volunteer = await getDocument<Volunteer>(COLLECTIONS.VOLUNTEERS, task.volunteerId);
      if (volunteer) {
        // Calculate running average rating
        const totalTasks = volunteer.totalTasksCompleted || 1;
        const newRating =
          ((volunteer.rating || 0) * (totalTasks - 1) + volunteerRating) / totalTasks;
        await updateDocument(COLLECTIONS.VOLUNTEERS, task.volunteerId, {
          rating: Math.round(newRating * 10) / 10,
        });
      }
    }

    // Publish task-completed event (for analytics and ML feedback loop)
    const completeMessage: TaskCompletedMessage = {
      taskId: req.params.id as string,
      needId: task.needId,
      volunteerId: task.volunteerId,
      outcome,
      feedback: feedback || "",
    };

    try {
      await publishMessage(TOPICS.TASK_COMPLETED, completeMessage as unknown as Record<string, unknown>);
    } catch (e) {
      console.warn("⚠️  Could not publish task-completed:", (e as Error).message);
    }

    res.json({
      success: true,
      message: "Feedback submitted successfully",
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Feedback error:", error);
    res.status(500).json({ success: false, error: "Failed to submit feedback" } as ApiResponse);
  }
});

// ---------- GET /tasks — List tasks (filtered) ----------
app.get("/tasks", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { volunteerId, needId, status, limit = "20" } = req.query;
    const limitNum = Math.min(parseInt(limit as string) || 20, 100);

    const filters: Array<{ field: string; operator: FirebaseFirestore.WhereFilterOp; value: unknown }> = [];

    // Volunteers can only see their own tasks
    if (req.user!.role !== "admin") {
      filters.push({ field: "volunteerId", operator: "==", value: req.user!.uid });
    } else {
      if (volunteerId) filters.push({ field: "volunteerId", operator: "==", value: volunteerId });
    }

    if (needId) filters.push({ field: "needId", operator: "==", value: needId });
    if (status) filters.push({ field: "status", operator: "==", value: status });

    const tasks = await queryDocuments<Task>(
      COLLECTIONS.TASKS,
      filters,
      limitNum,
      { field: "assignedAt", direction: "desc" }
    );

    res.json({
      success: true,
      data: tasks,
      total: tasks.length,
      page: 1,
      pageSize: limitNum,
      hasMore: tasks.length === limitNum,
    } as PaginatedResponse<Task>);
  } catch (error) {
    console.error("❌ List tasks error:", error);
    res.status(500).json({ success: false, error: "Failed to list tasks" } as ApiResponse);
  }
});

// ---------- POST /pubsub/need-identified — Pub/Sub push handler ----------
// This is called automatically by Pub/Sub when a new need is published
// (in production, Pub/Sub pushes to this endpoint)
app.post("/pubsub/need-identified", async (req, res) => {
  try {
    const { data } = parsePubSubMessage<NeedIdentifiedMessage>(req.body);

    console.log(`📨 Received need-identified event: ${data.needId} (urgency: ${data.urgencyScore})`);

    // For critical needs, auto-trigger dispatch
    if (data.urgencyScore >= 8) {
      const need = await getDocument<Need>(COLLECTIONS.NEEDS, data.needId);
      if (need && need.status === "active") {
        const candidates = await findBestVolunteers(need, 1);
        if (candidates.length > 0) {
          console.log(`🚨 Auto-dispatching for critical need: ${need.title}`);
          // The actual assignment logic would go here
          // (similar to the POST /dispatch route above)
        }
      }
    }

    // Acknowledge the message (so Pub/Sub doesn't retry)
    res.status(200).send("OK");
  } catch (error) {
    console.error("❌ Pub/Sub handler error:", error);
    res.status(500).send("Error processing message");
  }
});

// ============================================================
// START THE SERVER
// ============================================================
const PORT = parseInt(process.env.PORT || "8083");

app.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════════╗
  ║    🚀 Dispatch Service running on port ${PORT}     ║
  ╠══════════════════════════════════════════════════╣
  ║  Endpoints:                                     ║
  ║    GET  /health              → Health check     ║
  ║    POST /dispatch            → Trigger dispatch ║
  ║    POST /dispatch/assign     → Manual assign    ║
  ║    GET  /tasks/:id           → Task details     ║
  ║    GET  /tasks               → List tasks       ║
  ║    PATCH /tasks/:id/status   → Update status    ║
  ║    POST /tasks/:id/feedback  → Submit feedback  ║
  ║    POST /pubsub/need-identified → Pub/Sub hook  ║
  ╚══════════════════════════════════════════════════╝
  `);
});

export default app;
