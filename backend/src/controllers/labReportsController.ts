import crypto from "crypto";
import type { Response } from "express";
import { getDb, normalizePatientIdForQuery, parseJsonColumn } from "../config/db.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";
import {
  guessMimeType,
  readUploadedReportFile,
  sanitizeFileName,
  saveUploadedReportFile,
} from "../utils/fileStorage.js";

function hydrateLabReport(row: any) {
  if (!row) return row;
  return {
    ...row,
    result_values: parseJsonColumn(row.result_values, null),
  };
}

export async function getLabReports(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const requestedPatientId = req.query.patientId as string | undefined;
    const patientId = user.role === "patient" ? user.id : requestedPatientId;
    const db = getDb();

    if (patientId) {
      const normalized = normalizePatientIdForQuery(patientId);
      const rows = db
        .prepare(
          `SELECT * FROM lab_reports
           WHERE patient_id = ? OR patient_id = ?
           ORDER BY requested_at DESC`
        )
        .all(patientId, normalized);
      return res.json(rows.map(hydrateLabReport));
    }

    const rows = db.prepare("SELECT * FROM lab_reports ORDER BY requested_at DESC").all();
    return res.json(rows.map(hydrateLabReport));
  } catch (error) {
    console.error("Lab reports fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch lab reports" });
  }
}

export async function createLabReport(req: AuthenticatedRequest, res: Response) {
  try {
    const doctor = req.authUser!;
    const { patientId, patientName, testName, testCategory, priority, notes } = req.body;
    if (!patientId || !testName) {
      return res.status(400).json({ message: "Patient and test name are required" });
    }

    const db = getDb();
    const normPatient = normalizePatientIdForQuery(String(patientId));
    const patientRow = db
      .prepare("SELECT id, name FROM users WHERE (id = ? OR id = ?) AND role = 'patient' LIMIT 1")
      .get(String(patientId), normPatient) as { id: string; name: string } | undefined;

    if (!patientRow) {
      return res.status(404).json({ message: "Patient account not found" });
    }

    const id = `lab-rep-${crypto.randomUUID().slice(0, 8)}`;
    const requestedAt = new Date().toISOString();
    const resolvedPatientName = String(patientName || "").trim() || patientRow.name || "Patient";

    db.prepare(
      `INSERT INTO lab_reports (
        id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category,
        priority, status, notes, requested_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      patientRow.id,
      resolvedPatientName,
      doctor.id,
      doctor.name || "Attending Physician",
      String(testName).trim(),
      testCategory || "Clinical Laboratory",
      priority === "urgent" ? "urgent" : "routine",
      "pending",
      notes || null,
      requestedAt
    );

    const created = db.prepare("SELECT * FROM lab_reports WHERE id = ? LIMIT 1").get(id);
    return res.status(201).json(hydrateLabReport(created));
  } catch (error) {
    console.error("Create lab report error:", error);
    return res.status(500).json({ message: "Failed to create lab request" });
  }
}

export async function updateLabReport(req: AuthenticatedRequest, res: Response) {
  try {
    const { reportId } = req.params;
    const { status, resultSummary, resultValues, reportFileName, reportFileData } = req.body;
    const db = getDb();

    const existing = db
      .prepare("SELECT * FROM lab_reports WHERE id = ? LIMIT 1")
      .get(reportId) as any;
    if (!existing) {
      return res.status(404).json({ message: "Lab request not found" });
    }

    let nextFileName: string | null = null;
    let nextFilePath: string | null = null;
    let nextFileData: string | null = null;

    if (reportFileData && typeof reportFileData === "string" && !reportFileData.startsWith("/api/")) {
      try {
        const saved = saveUploadedReportFile(
          reportId,
          reportFileName || existing.report_file_name || "lab_report.pdf",
          reportFileData
        );
        nextFileName = saved.originalFileName;
        nextFilePath = saved.storedFileName;
        nextFileData = `/api/lab-reports/${encodeURIComponent(reportId)}/file`;
      } catch (err: any) {
        return res.status(400).json({ message: err?.message || "Invalid report file upload" });
      }
    } else if (reportFileName) {
      nextFileName = sanitizeFileName(String(reportFileName));
    }

    const completedAt = status === "completed" ? new Date().toISOString() : null;

    db.prepare(
      `UPDATE lab_reports
       SET status = COALESCE(?, status),
           result_summary = COALESCE(?, result_summary),
           result_values = COALESCE(?, result_values),
           report_file_name = COALESCE(?, report_file_name),
           report_file_path = COALESCE(?, report_file_path),
           report_file_data = COALESCE(?, report_file_data),
           completed_at = COALESCE(?, completed_at)
       WHERE id = ?`
    ).run(
      status || null,
      resultSummary ?? null,
      resultValues ? JSON.stringify(resultValues) : null,
      nextFileName,
      nextFilePath,
      nextFileData,
      completedAt,
      reportId
    );

    const updated = db.prepare("SELECT * FROM lab_reports WHERE id = ? LIMIT 1").get(reportId);
    return res.json(hydrateLabReport(updated));
  } catch (error) {
    console.error("Update lab report error:", error);
    return res.status(500).json({ message: "Failed to update lab report" });
  }
}

export async function uploadLabReportFile(req: AuthenticatedRequest, res: Response) {
  try {
    const { reportId } = req.params;
    const { fileName, fileData } = req.body || {};

    if (!fileName || !fileData) {
      return res.status(400).json({ message: "fileName and fileData are required" });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM lab_reports WHERE id = ? LIMIT 1")
      .get(reportId) as any;
    if (!existing) {
      return res.status(404).json({ message: "Lab request not found" });
    }

    const saved = saveUploadedReportFile(reportId, String(fileName), String(fileData));
    const fileUrl = `/api/lab-reports/${encodeURIComponent(reportId)}/file`;

    db.prepare(
      `UPDATE lab_reports
       SET report_file_name = ?,
           report_file_path = ?,
           report_file_data = ?
       WHERE id = ?`
    ).run(saved.originalFileName, saved.storedFileName, fileUrl, reportId);

    const updated = db.prepare("SELECT * FROM lab_reports WHERE id = ? LIMIT 1").get(reportId);
    return res.json(hydrateLabReport(updated));
  } catch (error: any) {
    console.error("Upload lab report file error:", error);
    return res.status(400).json({ message: error?.message || "Failed to store report file" });
  }
}

export async function downloadLabReportFile(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const { reportId } = req.params;
    const db = getDb();

    const report = db.prepare("SELECT * FROM lab_reports WHERE id = ? LIMIT 1").get(reportId) as any;
    if (!report) {
      return res.status(404).json({ message: "Lab report not found" });
    }

    if (user.role === "patient" && !idsMatch(user.id, report.patient_id)) {
      return res.status(403).json({ message: "Access denied: report belongs to another patient" });
    }

    const downloadName = sanitizeFileName(report.report_file_name || "lab-report.bin");

    if (report.report_file_path) {
      const loaded = readUploadedReportFile(report.report_file_path);
      if (loaded) {
        res.setHeader("Content-Type", guessMimeType(downloadName));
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

    return res.status(404).json({ message: "Report file not found on storage volume" });
  } catch (error) {
    console.error("Download lab report file error:", error);
    return res.status(500).json({ message: "Failed to read report file" });
  }
}
