import fs from "fs";
import path from "path";
import { env } from "../config/env.js";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB decoded limit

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
  if (ext === ".txt" || ext === ".csv") return "text/plain; charset=utf-8";
  if (ext === ".json") return "application/json";
  return "application/octet-stream";
}

function resolveInsideUploads(storedFileName: string): string {
  const baseDir = path.resolve(env.uploadsDir);
  const safeKey = path.basename(storedFileName);
  const resolved = path.resolve(baseDir, safeKey);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid upload file path");
  }
  return resolved;
}

export function saveUploadedReportFile(
  reportId: string,
  originalName: string,
  rawData: string | Buffer
): { storedFileName: string; originalFileName: string } {
  fs.mkdirSync(env.uploadsDir, { recursive: true });

  const cleanOriginal = sanitizeFileName(originalName);
  const cleanReportId = String(reportId).replace(/[^a-zA-Z0-9_-]/g, "");
  const storedFileName = `${cleanReportId}_${Date.now()}_${cleanOriginal}`;
  const targetPath = resolveInsideUploads(storedFileName);

  let buffer: Buffer;
  if (Buffer.isBuffer(rawData)) {
    buffer = rawData;
  } else {
    const trimmed = String(rawData || "").trim();
    const dataUrlMatch = /^data:([^;]+);base64,(.+)$/s.exec(trimmed);
    const base64Payload = dataUrlMatch ? dataUrlMatch[2] : trimmed;
    buffer = Buffer.from(base64Payload, "base64");
  }

  if (buffer.length === 0) {
    throw new Error("Uploaded file payload is empty or invalid");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error("Uploaded file exceeds 8 MB maximum limit");
  }

  fs.writeFileSync(targetPath, buffer);
  return {
    storedFileName,
    originalFileName: cleanOriginal,
  };
}

export function readUploadedReportFile(storedFileName: string): {
  filePath: string;
  buffer: Buffer;
} | null {
  const resolved = resolveInsideUploads(storedFileName);
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return {
    filePath: resolved,
    buffer: fs.readFileSync(resolved),
  };
}
