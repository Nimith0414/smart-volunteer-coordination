// ============================================================
// STORAGE.TS — Cloud Storage helpers
// ============================================================
// Cloud Storage is like Google Drive but for your app.
// You store files here: PDFs of surveys, photos from field workers,
// voice memos, CSV files from NGOs, etc.
//
// Two buckets (think of them as folders):
//   svc-raw-uploads    → original files as received
//   svc-processed-data → structured data after AI processing

import { Storage, Bucket } from "@google-cloud/storage";

// ---------- Bucket Names ----------
export const BUCKETS = {
  RAW_UPLOADS: process.env.RAW_UPLOADS_BUCKET || "svc-raw-uploads",
  PROCESSED_DATA: process.env.PROCESSED_DATA_BUCKET || "svc-processed-data",
} as const;

// ---------- Storage Client ----------
let storageClient: Storage | null = null;

function getStorageClient(): Storage {
  if (!storageClient) {
    storageClient = new Storage({
      projectId: process.env.GCLOUD_PROJECT || process.env.PROJECT_ID || "smart-volunteer-coord",
    });
  }
  return storageClient;
}

function getBucket(bucketName: string): Bucket {
  return getStorageClient().bucket(bucketName);
}

// ---------- Upload a File ----------
/**
 * Uploads a file (as a Buffer) to Cloud Storage
 *
 * @param bucketName - which bucket (use BUCKETS constant)
 * @param filePath - path within the bucket (e.g., "raw/org-123/survey.pdf")
 * @param fileBuffer - the actual file content
 * @param contentType - MIME type (e.g., "application/pdf", "image/jpeg")
 * @returns the full GCS URL (gs://bucket/path)
 *
 * Example:
 *   const url = await uploadFile(
 *     BUCKETS.RAW_UPLOADS,
 *     "raw/org-123/survey.pdf",
 *     pdfBuffer,
 *     "application/pdf"
 *   );
 *   // url = "gs://svc-raw-uploads/raw/org-123/survey.pdf"
 */
export async function uploadFile(
  bucketName: string,
  filePath: string,
  fileBuffer: Buffer,
  contentType: string
): Promise<string> {
  const bucket = getBucket(bucketName);
  const file = bucket.file(filePath);

  await file.save(fileBuffer, {
    contentType,
    metadata: {
      uploadedAt: new Date().toISOString(),
    },
  });

  const gcsUrl = `gs://${bucketName}/${filePath}`;
  console.log(`📁 Uploaded file to ${gcsUrl}`);
  return gcsUrl;
}

// ---------- Generate a Signed Upload URL ----------
/**
 * Creates a temporary URL that the Flutter app can use to upload
 * files directly to Cloud Storage (without going through your server).
 *
 * This is more efficient because:
 * - The file goes directly from the user's phone to Cloud Storage
 * - Your server doesn't need to handle large file transfers
 *
 * @param bucketName - which bucket
 * @param filePath - where to store the file
 * @param contentType - expected file type
 * @param expiresInMinutes - how long the URL is valid (default: 15 min)
 * @returns a temporary URL the client can PUT to
 */
export async function generateSignedUploadUrl(
  bucketName: string,
  filePath: string,
  contentType: string,
  expiresInMinutes: number = 15
): Promise<string> {
  const bucket = getBucket(bucketName);
  const file = bucket.file(filePath);

  const [signedUrl] = await file.getSignedUrl({
    action: "write",
    expires: Date.now() + expiresInMinutes * 60 * 1000,
    contentType,
    version: "v4",
  });

  return signedUrl;
}

// ---------- Generate a Signed Download URL ----------
/**
 * Creates a temporary URL to download/view a file.
 * Use this when the Flutter app needs to display uploaded photos, etc.
 */
export async function generateSignedDownloadUrl(
  bucketName: string,
  filePath: string,
  expiresInMinutes: number = 60
): Promise<string> {
  const bucket = getBucket(bucketName);
  const file = bucket.file(filePath);

  const [signedUrl] = await file.getSignedUrl({
    action: "read",
    expires: Date.now() + expiresInMinutes * 60 * 1000,
    version: "v4",
  });

  return signedUrl;
}

// ---------- Get File Metadata ----------
/**
 * Gets info about a file (size, type, when uploaded, etc.)
 */
export async function getFileMetadata(
  bucketName: string,
  filePath: string
): Promise<{
  size: number;
  contentType: string;
  created: string;
  updated: string;
} | null> {
  const bucket = getBucket(bucketName);
  const file = bucket.file(filePath);

  try {
    const [metadata] = await file.getMetadata();
    return {
      size: Number(metadata.size) || 0,
      contentType: (metadata.contentType as string) || "unknown",
      created: (metadata.timeCreated as string) || "",
      updated: (metadata.updated as string) || "",
    };
  } catch {
    return null; // File doesn't exist
  }
}

// ---------- Delete a File ----------
export async function deleteFile(
  bucketName: string,
  filePath: string
): Promise<void> {
  const bucket = getBucket(bucketName);
  await bucket.file(filePath).delete();
  console.log(`🗑️  Deleted file: gs://${bucketName}/${filePath}`);
}
