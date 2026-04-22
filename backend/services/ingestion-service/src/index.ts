// ============================================================
// INGESTION SERVICE — The front door for all raw data
// ============================================================
//
// WHAT THIS DOES:
// This is the first service that raw data hits when it enters the system.
// Field workers upload surveys, NGOs send reports, WhatsApp messages arrive —
// all of them come here first.
//
// THE FLOW:
// 1. Flutter app / external system sends data here
// 2. We validate it (is it a real PDF? is the data format correct?)
// 3. If it's a file → store in Cloud Storage
// 4. Log the ingestion in Firestore (so we can track what came in)
// 5. Publish a message to Pub/Sub ("hey, new data arrived!")
// 6. The processing pipeline (Person 2/3's job) picks it up from there
//
// YOUR SERVER DOES NOT PROCESS THE DATA — it just receives and routes it.
// This is the "decoupling" principle.

import express from "express";
import cors from "cors";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";

// Import from our shared library
import {
  initializeFirebase,
  createDocument,
  COLLECTIONS,
  publishMessage,
  createAllTopics,
  TOPICS,
  uploadFile,
  BUCKETS,
  generateSignedUploadUrl,
  authenticateUser,
  AuthenticatedRequest,
  IngestionLog,
  RawDataIngestedMessage,
  ApiResponse,
  DataSourceType,
} from "@svc/shared";

// ---------- Setup ----------

// Initialize Firebase (connects to emulator when running locally)
initializeFirebase();

// Create Express app (this is your web server)
const app = express();

// Middleware (runs before every request)
app.use(cors()); // Allow requests from Flutter app
app.use(express.json()); // Parse JSON request bodies

// Multer config for file uploads (stores in memory temporarily)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max
  },
  fileFilter: (_req, file, cb) => {
    // Only allow specific file types
    const allowedTypes = [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/webp",
      "audio/mpeg",
      "audio/wav",
      "text/csv",
    ];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`File type ${file.mimetype} not allowed. Allowed: ${allowedTypes.join(", ")}`));
    }
  },
});

// ============================================================
// ROUTES
// ============================================================

// ---------- Health Check ----------
// Cloud Run calls this to check if the service is alive
app.get("/health", (_req, res) => {
  res.json({ status: "healthy", service: "ingestion-service", timestamp: new Date().toISOString() });
});

// ---------- POST /ingest ----------
// Receives metadata about a new report (the file was already uploaded separately)
// Example: NGO says "we just submitted a field report about ward 42"
app.post("/ingest", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { sourceType, rawFileUrl, contentType, metadata } = req.body;

    // Validate required fields
    if (!sourceType || !contentType) {
      res.status(400).json({
        success: false,
        error: "Missing required fields: sourceType, contentType",
      } as ApiResponse);
      return;
    }

    // Validate sourceType is one of our known types
    const validSourceTypes: DataSourceType[] = [
      "paper_survey", "api_upload", "whatsapp", "csv_batch", "field_report", "manual_entry",
    ];
    if (!validSourceTypes.includes(sourceType)) {
      res.status(400).json({
        success: false,
        error: `Invalid sourceType. Must be one of: ${validSourceTypes.join(", ")}`,
      } as ApiResponse);
      return;
    }

    // Create a unique ID for this ingestion
    const ingestionLogId = uuidv4();

    // Save to Firestore (so we can track this data)
    const logData: Omit<IngestionLog, "id"> = {
      sourceType,
      organizationId: metadata?.organizationId || req.user?.uid || "unknown",
      rawFileUrl: rawFileUrl || "",
      contentType,
      status: "received",
      metadata: {
        reportedBy: req.user?.uid || "unknown",
        zone: metadata?.zone,
        timestamp: new Date(),
      },
      ingestedAt: new Date(),
    };

    await createDocument(COLLECTIONS.INGESTION_LOGS, logData as unknown as Record<string, unknown>, ingestionLogId);

    // Publish to Pub/Sub (so the processing pipeline knows)
    const message: RawDataIngestedMessage = {
      sourceType,
      organizationId: logData.organizationId,
      rawFileUrl: rawFileUrl || "",
      contentType,
      ingestionLogId,
      metadata: {
        reportedBy: req.user?.uid || "unknown",
        zone: metadata?.zone,
        timestamp: new Date().toISOString(),
      },
    };

    await publishMessage(TOPICS.RAW_DATA_INGESTED, message as unknown as Record<string, unknown>);

    // Return success (202 = "Accepted" — meaning we received it
    // but processing happens later, asynchronously)
    res.status(202).json({
      success: true,
      data: {
        ingestionLogId,
        message: "Data received and queued for processing",
      },
    } as ApiResponse);

    console.log(`✅ Ingested data: ${ingestionLogId} (type: ${sourceType})`);
  } catch (error) {
    console.error("❌ Ingestion error:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error during ingestion",
    } as ApiResponse);
  }
});

// ---------- POST /upload ----------
// Accepts a file upload (PDF, image, audio) from the Flutter app
// Stores it in Cloud Storage, then triggers the ingestion pipeline
app.post("/upload", authenticateUser, upload.single("file"), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({
        success: false,
        error: "No file uploaded. Send a file with field name 'file'",
      } as ApiResponse);
      return;
    }

    const { sourceType, zone, organizationId } = req.body;
    const orgId = organizationId || req.user?.uid || "unknown";
    const ingestionLogId = uuidv4();

    // Build the file path: raw/{orgId}/{timestamp}_{originalName}
    const timestamp = Date.now();
    const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    const filePath = `raw/${orgId}/${timestamp}_${safeName}`;

    // Upload to Cloud Storage
    const gcsUrl = await uploadFile(
      BUCKETS.RAW_UPLOADS,
      filePath,
      req.file.buffer,
      req.file.mimetype
    );

    // Save ingestion log to Firestore
    const logData: Omit<IngestionLog, "id"> = {
      sourceType: sourceType || "api_upload",
      organizationId: orgId,
      rawFileUrl: gcsUrl,
      contentType: req.file.mimetype,
      status: "received",
      metadata: {
        reportedBy: req.user?.uid || "unknown",
        zone: zone,
        timestamp: new Date(),
      },
      ingestedAt: new Date(),
    };

    await createDocument(COLLECTIONS.INGESTION_LOGS, logData as unknown as Record<string, unknown>, ingestionLogId);

    // Publish to Pub/Sub
    const message: RawDataIngestedMessage = {
      sourceType: sourceType || "api_upload",
      organizationId: orgId,
      rawFileUrl: gcsUrl,
      contentType: req.file.mimetype,
      ingestionLogId,
      metadata: {
        reportedBy: req.user?.uid || "unknown",
        zone: zone,
        timestamp: new Date().toISOString(),
      },
    };

    await publishMessage(TOPICS.RAW_DATA_INGESTED, message as unknown as Record<string, unknown>);

    res.status(202).json({
      success: true,
      data: {
        ingestionLogId,
        fileUrl: gcsUrl,
        message: "File uploaded and queued for processing",
      },
    } as ApiResponse);

    console.log(`✅ File uploaded: ${gcsUrl} (log: ${ingestionLogId})`);
  } catch (error) {
    console.error("❌ Upload error:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error during file upload",
    } as ApiResponse);
  }
});

// ---------- POST /upload-url ----------
// Returns a signed URL so the Flutter app can upload directly to Cloud Storage
// (more efficient than sending the file through this server)
app.post("/upload-url", authenticateUser, async (req: AuthenticatedRequest, res) => {
  try {
    const { fileName, contentType, organizationId } = req.body;

    if (!fileName || !contentType) {
      res.status(400).json({
        success: false,
        error: "Missing required fields: fileName, contentType",
      } as ApiResponse);
      return;
    }

    const orgId = organizationId || req.user?.uid || "unknown";
    const timestamp = Date.now();
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const filePath = `raw/${orgId}/${timestamp}_${safeName}`;

    const signedUrl = await generateSignedUploadUrl(
      BUCKETS.RAW_UPLOADS,
      filePath,
      contentType,
      15 // URL valid for 15 minutes
    );

    res.json({
      success: true,
      data: {
        uploadUrl: signedUrl,
        filePath,
        gcsUrl: `gs://${BUCKETS.RAW_UPLOADS}/${filePath}`,
        expiresIn: "15 minutes",
      },
    } as ApiResponse);
  } catch (error) {
    console.error("❌ Generate upload URL error:", error);
    res.status(500).json({
      success: false,
      error: "Failed to generate upload URL",
    } as ApiResponse);
  }
});

// ---------- POST /batch ----------
// Accepts a CSV file and creates individual ingestion events for each row
app.post("/batch", authenticateUser, upload.single("file"), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file || req.file.mimetype !== "text/csv") {
      res.status(400).json({
        success: false,
        error: "Please upload a CSV file",
      } as ApiResponse);
      return;
    }

    const csvContent = req.file.buffer.toString("utf-8");
    const lines = csvContent.split("\n").filter((line) => line.trim());

    if (lines.length < 2) {
      res.status(400).json({
        success: false,
        error: "CSV must have a header row and at least one data row",
      } as ApiResponse);
      return;
    }

    const batchId = uuidv4();
    const orgId = req.body.organizationId || req.user?.uid || "unknown";

    // Store the original CSV
    const filePath = `raw/${orgId}/batch_${batchId}.csv`;
    const gcsUrl = await uploadFile(
      BUCKETS.RAW_UPLOADS,
      filePath,
      req.file.buffer,
      "text/csv"
    );

    // Create one ingestion log for the batch
    const logData: Omit<IngestionLog, "id"> = {
      sourceType: "csv_batch",
      organizationId: orgId,
      rawFileUrl: gcsUrl,
      contentType: "text/csv",
      status: "received",
      metadata: {
        reportedBy: req.user?.uid || "unknown",
        zone: req.body.zone,
        timestamp: new Date(),
      },
      ingestedAt: new Date(),
    };

    await createDocument(COLLECTIONS.INGESTION_LOGS, logData as unknown as Record<string, unknown>, batchId);

    // Publish to Pub/Sub
    const message: RawDataIngestedMessage = {
      sourceType: "csv_batch",
      organizationId: orgId,
      rawFileUrl: gcsUrl,
      contentType: "text/csv",
      ingestionLogId: batchId,
      metadata: {
        reportedBy: req.user?.uid || "unknown",
        zone: req.body.zone,
        timestamp: new Date().toISOString(),
      },
    };

    await publishMessage(TOPICS.RAW_DATA_INGESTED, message as unknown as Record<string, unknown>);

    res.status(202).json({
      success: true,
      data: {
        batchId,
        fileUrl: gcsUrl,
        rowCount: lines.length - 1, // minus header
        message: `Batch of ${lines.length - 1} records queued for processing`,
      },
    } as ApiResponse);

    console.log(`✅ Batch uploaded: ${batchId} (${lines.length - 1} rows)`);
  } catch (error) {
    console.error("❌ Batch upload error:", error);
    res.status(500).json({
      success: false,
      error: "Internal server error during batch upload",
    } as ApiResponse);
  }
});

// ============================================================
// START THE SERVER
// ============================================================
const PORT = parseInt(process.env.PORT || "8080");

app.listen(PORT, async () => {
  console.log(`
  ╔══════════════════════════════════════════════════╗
  ║     🚀 Ingestion Service running on port ${PORT}    ║
  ╠══════════════════════════════════════════════════╣
  ║  Endpoints:                                     ║
  ║    GET  /health      → Health check             ║
  ║    POST /ingest      → Submit data metadata     ║
  ║    POST /upload      → Upload a file            ║
  ║    POST /upload-url  → Get direct upload URL    ║
  ║    POST /batch       → Upload CSV batch         ║
  ╚══════════════════════════════════════════════════╝
  `);

  // Create Pub/Sub topics on startup (safe to call multiple times)
  try {
    await createAllTopics();
    console.log("✅ Pub/Sub topics ready");
  } catch (error) {
    console.warn("⚠️  Could not create Pub/Sub topics (may need emulator running):", (error as Error).message);
  }
});

export default app;
