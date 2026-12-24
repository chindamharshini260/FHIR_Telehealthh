import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import path from "path";
import {
  getSupabaseServiceRoleKey,
  getSupabaseStorageBucket,
  getSupabaseUrl,
  isStorageConfigured,
} from "../config/env.js";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB decoded limit

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "text/plain",
  "text/csv",
  "application/json",
]);

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = "";

export class StorageNotConfiguredError extends Error {
  constructor(
    message = "Supabase Storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the backend environment."
  ) {
    super(message);
    this.name = "StorageNotConfiguredError";
  }
}

export function sanitizeFileName(rawName: string): string {
  const base = path.basename(String(rawName || "report.bin")).trim();
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "");
  return safe || "report.bin";
}

export function guessMimeType(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".txt") return "text/plain";
  if (ext === ".csv") return "text/csv";
  if (ext === ".json") return "application/json";
  return "application/octet-stream";
}

function getStorageClient(): SupabaseClient {
  if (!isStorageConfigured()) {
    throw new StorageNotConfiguredError();
  }
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();
  const configKey = `${url}::${key.slice(0, 12)}`;
  if (!cachedClient || cachedConfigKey !== configKey) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedConfigKey = configKey;
  }
  return cachedClient;
}

export function decodeUploadPayload(rawData: string | Buffer): {
  buffer: Buffer;
  declaredMime: string | null;
} {
  if (Buffer.isBuffer(rawData)) {
    return { buffer: rawData, declaredMime: null };
  }
  const trimmed = String(rawData || "").trim();
  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);
  const declaredMime = dataUrlMatch ? dataUrlMatch[1].trim().toLowerCase() : null;
  const base64Payload = dataUrlMatch ? dataUrlMatch[2] : trimmed;
  const buffer = Buffer.from(base64Payload, "base64");
  return { buffer, declaredMime };
}

export function buildStorageObjectKey(
  patientId: string,
  reportId: string,
  originalName: string
): string {
  const cleanPatient = String(patientId || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_");
  const cleanReport = String(reportId || "report").replace(/[^a-zA-Z0-9_-]/g, "_");
  const cleanOriginal = sanitizeFileName(originalName);
  return `patients/${cleanPatient}/lab-reports/${cleanReport}/${Date.now()}_${cleanOriginal}`;
}

export async function uploadReportToSupabase(
  patientId: string,
  reportId: string,
  originalName: string,
  rawData: string | Buffer
): Promise<{ objectPath: string; originalFileName: string; contentType: string; sizeBytes: number }> {
  const client = getStorageClient();
  const bucket = getSupabaseStorageBucket();

  const cleanOriginal = sanitizeFileName(originalName);
  const { buffer, declaredMime } = decodeUploadPayload(rawData);

  if (buffer.length === 0) {
    throw new Error("Uploaded file payload is empty or invalid");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error("Uploaded file exceeds 8 MB maximum limit");
  }

  const guessed = guessMimeType(cleanOriginal);
  const contentType =
    declaredMime && ALLOWED_MIME_TYPES.has(declaredMime)
      ? declaredMime
      : ALLOWED_MIME_TYPES.has(guessed)
      ? guessed
      : null;

  if (!contentType) {
    throw new Error("Unsupported file type. Allowed formats: PDF, PNG, JPG, TXT, CSV, JSON.");
  }

  const objectPath = buildStorageObjectKey(patientId, reportId, cleanOriginal);

  const { error } = await client.storage.from(bucket).upload(objectPath, buffer, {
    contentType,
    upsert: false,
  });

  if (error) {
    throw new Error(`Failed to upload medical document to Supabase Storage: ${error.message}`);
  }

  return {
    objectPath,
    originalFileName: cleanOriginal,
    contentType,
    sizeBytes: buffer.length,
  };
}

export async function downloadReportFromSupabase(
  objectPath: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const client = getStorageClient();
  const bucket = getSupabaseStorageBucket();

  const { data, error } = await client.storage.from(bucket).download(objectPath);
  if (error || !data) {
    return null;
  }

  const arrayBuffer = await data.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: data.type || guessMimeType(objectPath),
  };
}

export async function createSignedReportUrl(
  objectPath: string,
  expiresInSeconds = 120
): Promise<string | null> {
  const client = getStorageClient();
  const bucket = getSupabaseStorageBucket();
  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrl(objectPath, expiresInSeconds);
  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

export async function deleteReportFromSupabase(objectPath: string): Promise<void> {
  if (!objectPath || !isStorageConfigured()) return;
  try {
    const client = getStorageClient();
    const bucket = getSupabaseStorageBucket();
    await client.storage.from(bucket).remove([objectPath]);
  } catch (err) {
    console.warn("[Storage] Failed to remove old object:", err);
  }
}
