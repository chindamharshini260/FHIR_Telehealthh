import type { Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { mockLabReports, mockUsers } from "../models/mockStore.js";
import type { LabReport } from "../models/types.js";

export async function getLabReports(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const requestedPatientId = req.query.patientId as string | undefined;
    const patientId = user.role === "patient" ? user.id : requestedPatientId;

    if (!useMockDb && pool) {
      try {
        if (patientId) {
          const normalized = normalizePatientIdForQuery(patientId);
          const result = await pool.query(
            `SELECT * FROM lab_reports
             WHERE patient_id = $1 OR patient_id = $2
             ORDER BY requested_at DESC`,
            [patientId, normalized]
          );
          return res.json(result.rows);
        }
        const result = await pool.query("SELECT * FROM lab_reports ORDER BY requested_at DESC");
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG lab_reports fetch fallback:", err);
      }
    }
    const list = patientId
      ? mockLabReports.filter((r) => r.patient_id === patientId)
      : mockLabReports;
    return res.json(list);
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

    let resolvedPatientName = patientName;
    if (!resolvedPatientName && !useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(String(patientId));
        const uRes = await pool.query(
          "SELECT name FROM users WHERE id::text = $1 OR id::text = $2 LIMIT 1",
          [String(patientId), normalized]
        );
        if (uRes.rows[0]?.name) resolvedPatientName = uRes.rows[0].name;
      } catch {
        // Ignore lookup failure
      }
    }

    const pat = mockUsers.find((u) => u.id === patientId);
    const newReport: LabReport = {
      id: `lab-rep-${Date.now()}`,
      patient_id: String(patientId),
      patient_name: resolvedPatientName || pat?.name || "Patient",
      doctor_id: doctor.id,
      doctor_name: doctor.name || "Attending Physician",
      test_name: String(testName).trim(),
      test_category: testCategory || "Clinical Laboratory",
      priority: priority === "urgent" ? "urgent" : "routine",
      status: "pending",
      notes: notes || null,
      result_summary: null,
      result_values: null,
      report_file_name: null,
      report_file_data: null,
      requested_at: new Date().toISOString(),
      completed_at: null,
    };

    if (!useMockDb && pool) {
      try {
        const pgPatientId = normalizePatientIdForQuery(newReport.patient_id);
        const result = await pool.query(
          `INSERT INTO lab_reports (id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category, priority, status, notes, requested_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [
            newReport.id,
            pgPatientId,
            newReport.patient_name,
            newReport.doctor_id,
            newReport.doctor_name,
            newReport.test_name,
            newReport.test_category,
            newReport.priority,
            newReport.status,
            newReport.notes,
            newReport.requested_at,
          ]
        );
        return res.status(201).json(result.rows[0]);
      } catch (err) {
        console.warn("PG lab_reports insert fallback:", err);
      }
    }
    mockLabReports.unshift(newReport);
    return res.status(201).json(newReport);
  } catch (error) {
    console.error("Create lab report error:", error);
    return res.status(500).json({ message: "Failed to create lab request" });
  }
}

export async function updateLabReport(req: AuthenticatedRequest, res: Response) {
  try {
    const { reportId } = req.params;
    const { status, resultSummary, resultValues, reportFileName, reportFileData } = req.body;
    const completedAt = status === "completed" ? new Date().toISOString() : null;

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `UPDATE lab_reports
           SET status = COALESCE($1, status),
               result_summary = COALESCE($2, result_summary),
               result_values = COALESCE($3, result_values),
               report_file_name = COALESCE($4, report_file_name),
               report_file_data = COALESCE($5, report_file_data),
               completed_at = COALESCE($6, completed_at)
           WHERE id = $7 RETURNING *`,
          [
            status || null,
            resultSummary || null,
            resultValues ? JSON.stringify(resultValues) : null,
            reportFileName || null,
            reportFileData || null,
            completedAt,
            reportId,
          ]
        );
        if (result.rows.length > 0) {
          return res.json(result.rows[0]);
        }
      } catch (err) {
        console.warn("PG lab_reports update fallback:", err);
      }
    }

    const report = mockLabReports.find((r) => r.id === reportId);
    if (!report) {
      return res.status(404).json({ message: "Lab request not found" });
    }
    if (status) report.status = status;
    if (resultSummary !== undefined) report.result_summary = resultSummary;
    if (resultValues !== undefined) report.result_values = resultValues;
    if (reportFileName !== undefined) report.report_file_name = reportFileName;
    if (reportFileData !== undefined) report.report_file_data = reportFileData;
    if (status === "completed") report.completed_at = new Date().toISOString();

    return res.json(report);
  } catch (error) {
    console.error("Update lab report error:", error);
    return res.status(500).json({ message: "Failed to update lab report" });
  }
}
