// ============================================================
// INDEX.TS — Export everything from the shared library
// ============================================================
// This file re-exports everything so other services can do:
//   import { Volunteer, createDocument, publishMessage } from "@svc/shared";
// Instead of importing from individual files.

export * from "./types";
export * from "./firestore";
export * from "./pubsub";
export * from "./storage";
export * from "./auth";
