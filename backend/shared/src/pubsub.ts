// ============================================================
// PUBSUB.TS — Pub/Sub messaging helpers
// ============================================================
// Pub/Sub is like a post office for your services:
//   - Service A "publishes" a message to a "topic" (like mailing a letter)
//   - Service B "subscribes" to that topic (like having a mailbox)
//   - Service B gets the message and processes it
//
// WHY? Because services don't need to know about each other.
// The ingestion service just says "hey, new data arrived!" and
// whoever is listening will pick it up. This is called "decoupling".

import { PubSub, Topic } from "@google-cloud/pubsub";

// ---------- Topic Names (constants to avoid typos) ----------
export const TOPICS = {
  RAW_DATA_INGESTED: "raw-data-ingested",
  NEED_IDENTIFIED: "need-identified",
  VOLUNTEER_MATCHED: "volunteer-matched",
  TASK_ASSIGNED: "task-assigned",
  TASK_COMPLETED: "task-completed",
  DEAD_LETTER: "dead-letter",
} as const;

// ---------- Pub/Sub Client ----------
let pubsubClient: PubSub | null = null;

function getPubSubClient(): PubSub {
  if (!pubsubClient) {
    pubsubClient = new PubSub({
      projectId: process.env.GCLOUD_PROJECT || process.env.PROJECT_ID || "smart-volunteer-coord",
    });
  }
  return pubsubClient;
}

// Cache topic references so we don't create them repeatedly
const topicCache = new Map<string, Topic>();

function getTopic(topicName: string): Topic {
  if (!topicCache.has(topicName)) {
    topicCache.set(topicName, getPubSubClient().topic(topicName));
  }
  return topicCache.get(topicName)!;
}

// ---------- Publish a Message ----------
/**
 * Publishes a message to a Pub/Sub topic
 *
 * @param topicName - which topic to publish to (use TOPICS constant)
 * @param data - the message data (will be converted to JSON automatically)
 * @param attributes - optional metadata attached to the message
 * @returns the message ID (for tracking/debugging)
 *
 * Example usage:
 *   await publishMessage(TOPICS.RAW_DATA_INGESTED, {
 *     sourceType: "paper_survey",
 *     rawFileUrl: "gs://bucket/file.pdf"
 *   });
 */
export async function publishMessage(
  topicName: string,
  data: Record<string, unknown>,
  attributes?: Record<string, string>
): Promise<string> {
  const topic = getTopic(topicName);

  // Convert the data object to a Buffer (Pub/Sub requires this format)
  const messageBuffer = Buffer.from(JSON.stringify(data));

  const messageId = await topic.publishMessage({
    data: messageBuffer,
    attributes: attributes || {},
  });

  console.log(`📨 Published message ${messageId} to topic: ${topicName}`);
  return messageId;
}

// ---------- Parse an Incoming Message ----------
/**
 * When your service RECEIVES a Pub/Sub message (via push subscription),
 * it comes as a HTTP POST request. This function extracts the actual data.
 *
 * Pub/Sub sends messages in this format:
 * {
 *   "message": {
 *     "data": "base64encodedstring",
 *     "attributes": { ... }
 *   },
 *   "subscription": "projects/.../subscriptions/..."
 * }
 *
 * This function decodes the base64 string back to your original JSON.
 */
export function parsePubSubMessage<T>(requestBody: {
  message?: {
    data?: string;
    attributes?: Record<string, string>;
  };
}): { data: T; attributes: Record<string, string> } {
  if (!requestBody.message?.data) {
    throw new Error("Invalid Pub/Sub message: missing message.data");
  }

  // Decode from base64 → string → JSON
  const jsonString = Buffer.from(requestBody.message.data, "base64").toString("utf-8");
  const data = JSON.parse(jsonString) as T;
  const attributes = requestBody.message.attributes || {};

  return { data, attributes };
}

// ---------- Create Topics (for initial setup) ----------
/**
 * Creates all required Pub/Sub topics.
 * Run this once during project setup.
 * Safe to call multiple times — it won't fail if topics already exist.
 */
export async function createAllTopics(): Promise<void> {
  const client = getPubSubClient();

  for (const topicName of Object.values(TOPICS)) {
    try {
      await client.createTopic(topicName);
      console.log(`✅ Created topic: ${topicName}`);
    } catch (error: unknown) {
      const grpcError = error as { code?: number };
      if (grpcError.code === 6) {
        // ALREADY_EXISTS — that's fine
        console.log(`ℹ️  Topic already exists: ${topicName}`);
      } else {
        throw error;
      }
    }
  }
}
