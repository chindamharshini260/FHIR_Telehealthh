import crypto from "crypto";
import type { Response } from "express";
import {
  DatabaseNotConfiguredError,
  normalizePatientIdForQuery,
  parseJsonColumn,
  queryAll,
  queryOne,
  toIsoString,
} from "../config/db.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";
import {
  StorageNotConfiguredError,
  createSignedReportUrl,
  deleteReportFromSupabase,
  downloadReportFromSupabase,
  guessMimeType,
  sanitizeFileName,
  uploadReportToSupabase,
} from "../utils/supabaseStorage.js";

const VALID_LAB_STATUSES = new Set(["pending", "in_progress", "completed"]);

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError || error instanceof StorageNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

function hydrateLabReport(row: any) {
  if (!row) return row;
  return {
    ...row,
    result_values: parseJsonColumn(row.result_values, null),
    requested_at: row.requested_at ? toIsoString(row.requested_at) : row.requested_at,
    completed_at: row.completed_at ? toIsoString(row.completed_at) : null,
  };
}

export async function getLabReports(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const requestedPatientId = req.query.patientId as string | undefined;
    const patientId = user.role === "patient" ? user.id : requestedPatientId;

    if (patientId) {
      const normalized = normalizePatientIdForQuery(patientId);
      const rows = await queryAll(
        `SELECT * FROM public.lab_reports
         WHERE patient_id::text = $1 OR patient_id::text = $2
         ORDER BY requested_at DESC`,
        [patientId, normalized]
      );
      return res.json(rows.map(hydrateLabReport));
    }

    if (user.role === "doctor") {
      const normDoc = normalizePatientIdForQuery(user.id);
      const rows = await queryAll(
        `SELECT * FROM public.lab_reports
         WHERE doctor_id::text = $1 OR doctor_id::text = $2
         ORDER BY requested_at DESC`,
        [user.id, normDoc]
      );
      return res.json(rows.map(hydrateLabReport));
    }

    const rows = await queryAll("SELECT * FROM public.lab_reports ORDER BY requested_at DESC");
    return res.json(rows.map(hydrateLabReport));
  } catch (error) {
    return sendDbError(res, error, "Failed to fetch lab reports", "Lab reports fetch error:");
  }
}

export async function createLabReport(req: AuthenticatedRequest, res: Response) {
  try {
    const doctor = req.authUser!;
    const { patientId, patientName, testName, testCategory, priority, notes } = req.body;
    if (!patientId || !testName) {
      return res.status(400).json({ message: "Patient and test name are required" });
    }

    const normPatient = normalizePatientIdForQuery(String(patientId));
    const patientRow = await queryOne<{ id: string; name: string }>(
      "SELECT id, name FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
      [String(patientId), normPatient]
    );

    if (!patientRow) {
      return res.status(404).json({ message: "Patient account not found" });
    }

    const id = `lab-rep-${crypto.randomUUID().slice(0, 8)}`;
    const requestedAt = new Date().toISOString();
    const resolvedPatientName = String(patientName || "").trim() || patientRow.name || "Patient";

    const created = await queryOne(
      `INSERT INTO public.lab_reports (
        id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category,
        priority, status, notes, requested_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)
      RETURNING *`,
      [
        id,
        patientRow.id,
        resolvedPatientName,
        doctor.id,
        doctor.name || "Attending Physician",
        String(testName).trim(),
        testCategory || "Clinical Laboratory",
        priority === "urgent" ? "urgent" : "routine",
        notes ? String(notes).trim() : null,
        requestedAt,
      ]
    );

    return res.status(201).json(hydrateLabReport(created));
  } catch (error) {
    return sendDbError(res, error, "Failed to create lab request", "Create lab report error:");
  }
}

export async function updateLabReport(req: AuthenticatedRequest, res: Response) {
  try {
    const { reportId } = req.params;
    const { status, resultSummary, resultValues, reportFileName, reportFileData } = req.body;

    if (status !== undefined && status !== null && !VALID_LAB_STATUSES.has(String(status))) {
      return res.status(400).json({
        message: "Invalid lab report status. Allowed values: pending, in_progress, completed.",
      });
    }

    const existing = await queryOne<any>(
      "SELECT * FROM public.lab_reports WHERE id = $1 LIMIT 1",
      [reportId]
    );
    if (!existing) {
      return res.status(404).json({ message: "Lab request not found" });
    }

    let nextFileName: string | null = null;
    let nextFilePath: string | null = null;
    let nextFileData: string | null = null;
    let oldPathToDelete: string | null = null;

    if (reportFileData && typeof reportFileData === "string" && !reportFileData.startsWith("/api/")) {
      try {
        const uploaded = await uploadReportToSupabase(
          existing.patient_id,
          reportId,
          reportFileName || existing.report_file_name || "lab_report.pdf",
          reportFileData
        );
        nextFileName = uploaded.originalFileName;
        nextFilePath = uploaded.objectPath;
        nextFileData = `/api/lab-reports/${encodeURIComponent(reportId)}/file`;
        if (existing.report_file_path && existing.report_file_path !== nextFilePath) {
          oldPathToDelete = existing.report_file_path;
        }
      } catch (err: any) {
        if (err instanceof StorageNotConfiguredError) {
          return res.status(503).json({ message: err.message, code: err.name });
        }
        return res.status(400).json({ message: err?.message || "Invalid report file upload" });
      }
    } else if (reportFileName) {
      nextFileName = sanitizeFileName(String(reportFileName));
    }

    const completedAt = status === "completed" ? new Date().toISOString() : null;

    const updated = await queryOne(
      `UPDATE public.lab_reports
       SET status = COALESCE($1, status),
           result_summary = COALESCE($2, result_summary),
           result_values = COALESCE($3::jsonb, result_values),
           report_file_name = COALESCE($4, report_file_name),
           report_file_path = COALESCE($5, report_file_path),
           report_file_data = COALESCE($6, report_file_data),
           completed_at = COALESCE($7, completed_at)
       WHERE id = $8
       RETURNING *`,
      [
        status ? String(status) : null,
        resultSummary ?? null,
        resultValues ? JSON.stringify(resultValues) : null,
        nextFileName,
        nextFilePath,
        nextFileData,
        completedAt,
        reportId,
      ]
    );

    if (oldPathToDelete) {
      void deleteReportFromSupabase(oldPathToDelete);
    }

    return res.json(hydrateLabReport(updated));
  } catch (error) {
    return sendDbError(res, error, "Failed to update lab report", "Update lab report error:");
  }
}

export async function uploadLabReportFile(req: AuthenticatedRequest, res: Response) {
  try {
    const { reportId } = req.params;
    const { fileName, fileData } = req.body || {};

    if (!fileName || !fileData) {
      return res.status(400).json({ message: "fileName and fileData are required" });
    }

    const existing = await queryOne<any>(
      "SELECT * FROM public.lab_reports WHERE id = $1 LIMIT 1",
      [reportId]
    );
    if (!existing) {
      return res.status(404).json({ message: "Lab request not found" });
    }

    const uploaded = await uploadReportToSupabase(
      existing.patient_id,
      reportId,
      String(fileName),
      String(fileData)
    );
    const fileUrl = `/api/lab-reports/${encodeURIComponent(reportId)}/file`;
    const oldPath = existing.report_file_path;

    const updated = await queryOne(
      `UPDATE public.lab_reports
       SET report_file_name = $1,
           report_file_path = $2,
           report_file_data = $3
       WHERE id = $4
       RETURNING *`,
      [uploaded.originalFileName, uploaded.objectPath, fileUrl, reportId]
    );

    if (oldPath && oldPath !== uploaded.objectPath) {
      void deleteReportFromSupabase(oldPath);
    }

    return res.json(hydrateLabReport(updated));
  } catch (error: any) {
    if (error instanceof DatabaseNotConfiguredError || error instanceof StorageNotConfiguredError) {
      return res.status(503).json({ message: error.message, code: error.name });
    }
    console.error("Upload lab report file error:", error);
    return res.status(400).json({ message: error?.message || "Failed to store report file" });
  }
}

export async function downloadLabReportFile(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const { reportId } = req.params;

    const report = await queryOne<any>(
      "SELECT * FROM public.lab_reports WHERE id = $1 LIMIT 1",
      [reportId]
    );
    if (!report) {
      return res.status(404).json({ message: "Lab report not found" });
    }

    if (user.role === "patient" && !idsMatch(user.id, report.patient_id)) {
      return res.status(403).json({ message: "Access denied: report belongs to another patient" });
    }

    const downloadName = sanitizeFileName(report.report_file_name || "lab-report.bin");

    if (report.report_file_path) {
      if (req.query.mode === "signed-url") {
        const signedUrl = await createSignedReportUrl(report.report_file_path, 120);
        if (signedUrl) {
          return res.json({ url: signedUrl, expiresInSeconds: 120, fileName: downloadName });
        }
      }
      const loaded = await downloadReportFromSupabase(report.report_file_path);
      if (loaded) {
        res.setHeader("Content-Type", loaded.contentType || guessMimeType(downloadName));
        res.setHeader("Content-Disposition", `attachment; filename="${downloadName}"`);
        return res.send(loaded.buffer);
      }
    }

    if (
      typeof report.report_file_data === "string" &&
      report.report_file_data.startsWith("data:")
    ) {
      const match = /^data:([^;]+);base64,(.+)$/s.exec(report.report_file_data);
      if (match) {
        res.setHeader("Content-Type", match[1] || guessMimeType(downloadName));
        res.setHeader("Content-Disposition", `attachment; filename="${downloadName}"`);
        return res.send(Buffer.from(match[2], "base64"));
      }
    }

    return res.status(404).json({ message: "Report file not found in Supabase Storage" });
  } catch (error) {
    return sendDbError(res, error, "Failed to read report file", "Download lab report file error:");
  }
}
