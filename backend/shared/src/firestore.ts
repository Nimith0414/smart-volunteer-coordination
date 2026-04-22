// ============================================================
// FIRESTORE.TS — All Firestore (database) operations
// ============================================================
// Firestore is a NoSQL database by Google. Think of it like
// a giant folder system:
//   Collection (folder) → Documents (files) → Fields (data inside)
//
// Example:
//   volunteers (collection)
//     └── vol-001 (document)
//         ├── name: "Rahul"
//         ├── email: "rahul@example.com"
//         └── skills: ["medical", "teaching"]

import * as admin from "firebase-admin";
import { GeoLocation } from "./types";

// We use geohash to search "nearby" locations in Firestore
// (Firestore can't do "find all points within 5km" natively)
import { geohashForLocation, geohashQueryBounds, distanceBetween } from "geofire-common";

// ---------- Initialize Firebase Admin SDK ----------
// This creates a single connection to Firebase that all functions share.
// In the emulator, it auto-connects to the local emulator.
// In production (Cloud Run), it auto-connects to real Firebase.

let initialized = false;

export function initializeFirebase(): admin.app.App {
  if (!initialized) {
    admin.initializeApp({
      // When running locally with emulators, no credentials needed
      // When running on Cloud Run, it auto-uses the service account
      projectId: process.env.GCLOUD_PROJECT || process.env.PROJECT_ID || "smart-volunteer-coord",
    });
    initialized = true;
  }
  return admin.app();
}

// Get references to the database
export function getFirestore(): admin.firestore.Firestore {
  initializeFirebase();
  return admin.firestore();
}

// ---------- Collection Names (constants to avoid typos) ----------
export const COLLECTIONS = {
  VOLUNTEERS: "volunteers",
  NEEDS: "needs",
  TASKS: "tasks",
  ORGANIZATIONS: "organizations",
  INGESTION_LOGS: "ingestion_logs",
} as const;

// ---------- Generic CRUD Helpers ----------
// CRUD = Create, Read, Update, Delete
// These are reusable functions so you don't rewrite database code everywhere

/**
 * CREATE a new document in a collection
 * @param collection - which collection (e.g., "volunteers")
 * @param data - the data to store
 * @param id - optional custom ID (if not provided, Firestore generates one)
 */
export async function createDocument<T extends Record<string, unknown>>(
  collection: string,
  data: T,
  id?: string
): Promise<string> {
  const db = getFirestore();

  if (id) {
    // Use custom ID
    await db.collection(collection).doc(id).set({
      ...data,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return id;
  } else {
    // Let Firestore generate a random ID
    const docRef = await db.collection(collection).add({
      ...data,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return docRef.id;
  }
}

/**
 * READ a single document by ID
 * @returns the document data, or null if it doesn't exist
 */
export async function getDocument<T>(
  collection: string,
  id: string
): Promise<(T & { id: string }) | null> {
  const db = getFirestore();
  const doc = await db.collection(collection).doc(id).get();

  if (!doc.exists) {
    return null;
  }

  return { id: doc.id, ...doc.data() } as T & { id: string };
}

/**
 * UPDATE specific fields of a document (doesn't overwrite the whole thing)
 */
export async function updateDocument(
  collection: string,
  id: string,
  data: Record<string, unknown>
): Promise<void> {
  const db = getFirestore();
  await db.collection(collection).doc(id).update({
    ...data,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/**
 * DELETE a document
 */
export async function deleteDocument(
  collection: string,
  id: string
): Promise<void> {
  const db = getFirestore();
  await db.collection(collection).doc(id).delete();
}

/**
 * QUERY documents with filters
 * @param collection - which collection
 * @param filters - array of [field, operator, value] conditions
 * @param limit - max number of results
 * @param orderBy - field to sort by
 */
export async function queryDocuments<T>(
  collection: string,
  filters: Array<{
    field: string;
    operator: admin.firestore.WhereFilterOp; // "==", ">=", "in", etc.
    value: unknown;
  }>,
  limit: number = 50,
  orderBy?: { field: string; direction: "asc" | "desc" }
): Promise<Array<T & { id: string }>> {
  const db = getFirestore();
  let query: admin.firestore.Query = db.collection(collection);

  // Apply each filter
  for (const filter of filters) {
    query = query.where(filter.field, filter.operator, filter.value);
  }

  // Apply sorting
  if (orderBy) {
    query = query.orderBy(orderBy.field, orderBy.direction);
  }

  // Apply limit
  query = query.limit(limit);

  const snapshot = await query.get();
  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Array<T & { id: string }>;
}

// ---------- Geo-Query Helpers ----------
// These help you find volunteers/needs NEAR a location
// Example: "Find all volunteers within 10km of this disease outbreak"

/**
 * Creates a geohash string from latitude/longitude
 * Call this before saving any document with a location
 */
export function createGeohash(location: GeoLocation): string {
  return geohashForLocation([location.latitude, location.longitude]);
}

/**
 * Find documents near a location within a radius
 * @param collection - which collection to search
 * @param center - the center point (lat/lng)
 * @param radiusKm - search radius in kilometers
 */
export async function queryNearby<T>(
  collection: string,
  center: GeoLocation,
  radiusKm: number
): Promise<Array<T & { id: string; distanceKm: number }>> {
  const db = getFirestore();
  const radiusMeters = radiusKm * 1000;

  // Get geohash boundaries for the search area
  const bounds = geohashQueryBounds(
    [center.latitude, center.longitude],
    radiusMeters
  );

  // Run multiple queries (one per geohash range) in parallel
  const promises = bounds.map((bound) => {
    const query = db
      .collection(collection)
      .orderBy("geohash")
      .startAt(bound[0])
      .endAt(bound[1]);
    return query.get();
  });

  const snapshots = await Promise.all(promises);

  // Combine results and filter by exact distance
  const results: Array<T & { id: string; distanceKm: number }> = [];

  for (const snapshot of snapshots) {
    for (const doc of snapshot.docs) {
      const data = doc.data();
      const docLocation = data.location as GeoLocation;

      // Calculate exact distance (geohash gives approximate area,
      // so we double-check with exact math)
      const distanceKm =
        distanceBetween(
          [docLocation.latitude, docLocation.longitude],
          [center.latitude, center.longitude]
        ) / 1000;

      if (distanceKm <= radiusKm) {
        results.push({
          id: doc.id,
          ...data,
          distanceKm: Math.round(distanceKm * 100) / 100,
        } as T & { id: string; distanceKm: number });
      }
    }
  }

  // Sort by distance (closest first)
  return results.sort((a, b) => a.distanceKm - b.distanceKm);
}
