// ============================================================
// TYPES.TS — All the data shapes used across the entire system
// ============================================================
// Think of these as "blueprints" for your data.
// Every volunteer, need, task etc. MUST follow these shapes.
// This prevents bugs like forgetting a field or using wrong data types.

// ---------- Volunteer ----------
export interface Volunteer {
  id: string;
  name: string;
  email: string;
  phone: string;
  location: GeoLocation;
  geohash: string; // Used for location-based searching (explained later)
  skills: string[]; // e.g., ["medical", "teaching", "logistics"]
  availability: "weekdays" | "weekends" | "full_time" | "flexible";
  availableHours: number; // hours per week they can volunteer
  status: "active" | "inactive" | "busy";
  fcmToken: string; // Firebase Cloud Messaging token for push notifications
  totalTasksCompleted: number;
  rating: number; // 0-5 star rating based on feedback
  organizationId?: string; // optional — if they belong to an NGO
  createdAt: Date;
  updatedAt: Date;
}

// ---------- Community Need ----------
export interface Need {
  id: string;
  title: string; // e.g., "Dengue outbreak in Ward 42"
  description: string;
  category: NeedCategory;
  subcategory: string;
  urgencyScore: number; // 1-10, where 10 = most urgent
  location: GeoLocation;
  geohash: string;
  zone: string; // e.g., "ward-42"
  requiredSkills: string[];
  volunteersNeeded: number;
  volunteersAssigned: number;
  status: "active" | "in_progress" | "resolved" | "closed";
  reportedBy: string; // organization ID
  sourceType: DataSourceType;
  rawDataRef?: string; // link to original file in Cloud Storage
  createdAt: Date;
  updatedAt: Date;
}

// ---------- Task (links a Volunteer to a Need) ----------
export interface Task {
  id: string;
  needId: string;
  volunteerId: string;
  organizationId: string;
  status: "pending" | "assigned" | "accepted" | "in_progress" | "completed" | "cancelled";
  assignmentType: "auto" | "manual"; // auto = system decided, manual = coordinator decided
  outcome?: "success" | "partial" | "failed";
  feedback?: string;
  assignedAt: Date;
  acceptedAt?: Date;
  completedAt?: Date;
}

// ---------- Organization (NGO / Social Group) ----------
export interface Organization {
  id: string;
  name: string;
  type: "ngo" | "social_group" | "government" | "other";
  zones: string[]; // areas they operate in
  contactEmail: string;
  contactPhone: string;
  adminUserId: string; // Firebase Auth UID of the admin
  isVerified: boolean;
  createdAt: Date;
}

// ---------- Ingestion Log (tracks every piece of raw data coming in) ----------
export interface IngestionLog {
  id: string;
  sourceType: DataSourceType;
  organizationId: string;
  rawFileUrl: string; // Cloud Storage path
  contentType: string; // "application/pdf", "image/jpeg", etc.
  status: "received" | "processing" | "processed" | "failed";
  processedData?: Record<string, unknown>; // the structured data after processing
  errorMessage?: string;
  metadata: {
    reportedBy: string;
    zone?: string;
    timestamp: Date;
  };
  ingestedAt: Date;
  processedAt?: Date;
}

// ---------- Shared Types ----------
export interface GeoLocation {
  latitude: number;
  longitude: number;
}

export type NeedCategory =
  | "health"
  | "education"
  | "food"
  | "shelter"
  | "disaster_relief"
  | "sanitation"
  | "blood_donation"
  | "environment"
  | "other";

export type DataSourceType =
  | "paper_survey"
  | "api_upload"
  | "whatsapp"
  | "csv_batch"
  | "field_report"
  | "manual_entry";

// ---------- Pub/Sub Message Types ----------
// These define the shape of messages sent between services via Pub/Sub

export interface RawDataIngestedMessage {
  sourceType: DataSourceType;
  organizationId: string;
  rawFileUrl: string;
  contentType: string;
  ingestionLogId: string;
  metadata: {
    reportedBy: string;
    zone?: string;
    timestamp: string; // ISO string (Pub/Sub messages use strings, not Date objects)
  };
}

export interface NeedIdentifiedMessage {
  needId: string;
  category: NeedCategory;
  urgencyScore: number;
  location: GeoLocation;
  requiredSkills: string[];
  volunteersNeeded: number;
}

export interface TaskAssignedMessage {
  taskId: string;
  needId: string;
  volunteerId: string;
  volunteerFcmToken: string;
  needTitle: string;
  urgencyScore: number;
}

export interface TaskCompletedMessage {
  taskId: string;
  needId: string;
  volunteerId: string;
  outcome: "success" | "partial" | "failed";
  feedback?: string;
}

// ---------- API Request/Response Types ----------

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface HeatmapDataPoint {
  lat: number;
  lng: number;
  weight: number; // urgency-weighted count
  category: NeedCategory;
  zone: string;
  needCount: number;
}
