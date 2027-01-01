import { Router } from "express";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import {
  aefiReports,
  coldChainEquipment,
  coldChainTemperatureLogs,
  dqaAssessments,
  siaReadinessAssessments,
  siaLqasLots,
} from "@shared/schema";
import { evaluateWhoLqasLot } from "@shared/seasonalAccessibility";
import { isAuthenticated } from "../auth";
import { requireTenant } from "../auth/tenantResolver";
import { requireDbUser } from "../auth/loadDbUser";
import { safeErrorMessage } from "../errorUtils";
import { getGeoScope, recordInGeoScope, requireAnyPermission, logAudit } from "../routes";

export const globalStandardsRouter = Router();
const auth = [isAuthenticated, requireTenant, requireDbUser] as const;

// ─── WHO AEFI Pharmacovigilance ──────────────────────────────────────────────

const createAefiSchema = z.object({
  facilityId: z.number().int().positive(),
  clientId: z.string().optional().nullable(),
  vaccinationId: z.number().int().positive().optional().nullable(),
  vaccineName: z.string().min(1).max(120),
  batchNumber: z.string().max(80).optional().nullable(),
  diluentBatchNumber: z.string().max(80).optional().nullable(),
  vaccinationDate: z.string().optional().nullable(),
  onsetDate: z.string().min(1),
  isSerious: z.boolean().default(false),
  seriousnessCriteria: z.array(z.string().max(80)).default([]),
  reactionCode: z.string().max(64).optional().nullable(),
  reactionDescription: z.string().min(3).max(4000),
  outcome: z.enum(["recovered", "recovering", "not_recovered", "sequelae", "fatal", "unknown"]).default("recovering"),
});

const causalitySchema = z.object({
  investigationStatus: z.enum(["reported", "investigating", "completed"]).optional(),
  causalityClassification: z.enum([
    "pending",
    "consistent_causal",
    "indeterminate",
    "inconsistent_coincidental",
    "unclassifiable",
  ]),
  causalityNotes: z.string().max(4000).optional().nullable(),
});

globalStandardsRouter.get("/aefi", ...auth, async (req: any, res) => {
  try {
    const scope = await getGeoScope(req.dbUser, req.tenantId);
    const rows = await db
      .select()
      .from(aefiReports)
      .where(eq(aefiReports.tenantId, req.tenantId))
      .orderBy(desc(aefiReports.reportedDate))
      .limit(200);
    const filtered = scope.all
      ? rows
      : rows.filter((r) => recordInGeoScope(scope, { facilityId: r.facilityId }));
    res.json(filtered);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to load AEFI reports") });
  }
});

globalStandardsRouter.post(
  "/aefi",
  ...auth,
  requireAnyPermission(["create_client", "edit_client", "manage_session_plans", "conduct_supervision", "manage_reports"]),
  async (req: any, res) => {
    try {
      const parsed = createAefiSchema.parse(req.body);
      const scope = await getGeoScope(req.dbUser, req.tenantId);
      if (!scope.all && !recordInGeoScope(scope, { facilityId: parsed.facilityId })) {
        return res.status(403).json({ message: "Forbidden: facility outside your geographic scope" });
      }
      const [created] = await db
        .insert(aefiReports)
        .values({
          tenantId: req.tenantId,
          facilityId: parsed.facilityId,
          clientId: parsed.clientId ?? null,
          vaccinationId: parsed.vaccinationId ?? null,
          vaccineName: parsed.vaccineName,
          batchNumber: parsed.batchNumber ?? null,
          diluentBatchNumber: parsed.diluentBatchNumber ?? null,
          vaccinationDate: parsed.vaccinationDate ? new Date(parsed.vaccinationDate) : null,
          onsetDate: new Date(parsed.onsetDate),
          isSerious: parsed.isSerious,
          seriousnessCriteria: parsed.seriousnessCriteria,
          reactionCode: parsed.reactionCode ?? null,
          reactionDescription: parsed.reactionDescription,
          outcome: parsed.outcome,
          reportedByUserId: req.dbUser?.id ?? null,
        })
        .returning();
      await logAudit(req, "create_aefi_report", "aefi_reports", null, null, {
        id: created.id,
        facilityId: created.facilityId,
        vaccineName: created.vaccineName,
        isSerious: created.isSerious,
      });
      res.status(201).json(created);
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ message: "Invalid AEFI report payload", errors: err.errors });
      }
      res.status(500).json({ message: safeErrorMessage(err, "Failed to create AEFI report") });
    }
  },
);

globalStandardsRouter.patch(
  "/aefi/:id/causality",
  ...auth,
  requireAnyPermission(["approve_plans", "microplans.approve", "conduct_supervision", "manage_reports"]),
  async (req: any, res) => {
    try {
      const parsed = causalitySchema.parse(req.body);
      const [updated] = await db
        .update(aefiReports)
        .set({
          causalityClassification: parsed.causalityClassification,
          causalityNotes: parsed.causalityNotes ?? null,
          investigationStatus: parsed.investigationStatus ?? "completed",
          causalityReviewedBy: req.dbUser?.id ?? null,
          causalityReviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(aefiReports.id, req.params.id), eq(aefiReports.tenantId, req.tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ message: "AEFI report not found" });
      await logAudit(req, "update_aefi_causality", "aefi_reports", null, null, {
        id: updated.id,
        causalityClassification: updated.causalityClassification,
      });
      res.json(updated);
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ message: "Invalid causality payload", errors: err.errors });
      }
      res.status(500).json({ message: safeErrorMessage(err, "Failed to update AEFI causality") });
    }
  },
);

globalStandardsRouter.get("/aefi/:id/vigiflow", ...auth, async (req: any, res) => {
  try {
    const [report] = await db
      .select()
      .from(aefiReports)
      .where(and(eq(aefiReports.id, req.params.id), eq(aefiReports.tenantId, req.tenantId)))
      .limit(1);
    if (!report) return res.status(404).json({ message: "AEFI report not found" });
    res.json({
      schema: "WHO-UMC-VigiFlow-E2B-R3-Summary",
      caseId: report.id,
      reportDate: report.reportedDate,
      serious: report.isSerious,
      seriousnessCriteria: report.seriousnessCriteria,
      reaction: {
        code: report.reactionCode,
        description: report.reactionDescription,
        onsetDate: report.onsetDate,
        outcome: report.outcome,
      },
      suspectVaccine: {
        name: report.vaccineName,
        batchNumber: report.batchNumber,
        diluentBatchNumber: report.diluentBatchNumber,
        vaccinationDate: report.vaccinationDate,
      },
      causality: {
        classification: report.causalityClassification,
        notes: report.causalityNotes,
        reviewedAt: report.causalityReviewedAt,
      },
    });
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to export VigiFlow summary") });
  }
});

// ─── WHO EVM E2 Cold Chain Temperature & RTM IoT Excursions ──────────────────

const createTempLogSchema = z.object({
  equipmentId: z.number().int().positive(),
  facilityId: z.number().int().positive(),
  temperatureC: z.number().min(-90).max(60),
  recordedAt: z.string().optional(),
  readingSession: z.enum(["morning", "afternoon", "rtm_iot"]).default("morning"),
  source: z.enum(["manual", "nexleaf", "fridgetag", "berlinger", "parsyl", "rtm_webhook"]).default("manual"),
  sensorId: z.string().max(120).optional().nullable(),
  correctiveAction: z.string().max(2000).optional().nullable(),
});

export function evaluateWhoColdChainExcursion(temperatureC: number): {
  isExcursion: boolean;
  excursionType: "heat_alarm" | "freeze_alarm" | null;
} {
  if (temperatureC > 8.0) return { isExcursion: true, excursionType: "heat_alarm" };
  if (temperatureC < 2.0) return { isExcursion: true, excursionType: "freeze_alarm" };
  return { isExcursion: false, excursionType: null };
}

globalStandardsRouter.get("/cold-chain/temperature-logs", ...auth, async (req: any, res) => {
  try {
    const scope = await getGeoScope(req.dbUser, req.tenantId);
    const equipmentId = req.query.equipmentId ? Number(req.query.equipmentId) : null;
    const condition = equipmentId
      ? and(eq(coldChainTemperatureLogs.tenantId, req.tenantId), eq(coldChainTemperatureLogs.equipmentId, equipmentId))
      : eq(coldChainTemperatureLogs.tenantId, req.tenantId);
    const rows = await db
      .select()
      .from(coldChainTemperatureLogs)
      .where(condition)
      .orderBy(desc(coldChainTemperatureLogs.recordedAt))
      .limit(500);
    const filtered = scope.all
      ? rows
      : rows.filter((r) => recordInGeoScope(scope, { facilityId: r.facilityId }));
    res.json(filtered);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to load temperature logs") });
  }
});

globalStandardsRouter.post(
  "/cold-chain/temperature-logs",
  ...auth,
  requireAnyPermission(["manage_stock", "manage_facilities", "manage_session_plans"]),
  async (req: any, res) => {
    try {
      const parsed = createTempLogSchema.parse(req.body);
      const scope = await getGeoScope(req.dbUser, req.tenantId);
      if (!scope.all && !recordInGeoScope(scope, { facilityId: parsed.facilityId })) {
        return res.status(403).json({ message: "Forbidden: facility outside your geographic scope" });
      }
      const { isExcursion, excursionType } = evaluateWhoColdChainExcursion(parsed.temperatureC);
      const recordedAt = parsed.recordedAt ? new Date(parsed.recordedAt) : new Date();

      const [created] = await db
        .insert(coldChainTemperatureLogs)
        .values({
          tenantId: req.tenantId,
          equipmentId: parsed.equipmentId,
          facilityId: parsed.facilityId,
          recordedAt,
          temperatureC: parsed.temperatureC.toFixed(2),
          readingSession: parsed.readingSession,
          source: parsed.source,
          sensorId: parsed.sensorId ?? null,
          isExcursion,
          excursionType,
          correctiveAction: parsed.correctiveAction ?? null,
          recordedByUserId: req.dbUser?.id ?? null,
        })
        .returning();

      // Keep equipment.lastTemperatureCheck in sync (non-destructive update)
      await db
        .update(coldChainEquipment)
        .set({ lastTemperatureCheck: recordedAt.toISOString().slice(0, 10) } as any)
        .where(and(eq(coldChainEquipment.id, parsed.equipmentId), eq(coldChainEquipment.tenantId, req.tenantId)))
        .catch(() => {});

      res.status(201).json(created);
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ message: "Invalid temperature reading payload", errors: err.errors });
      }
      res.status(500).json({ message: safeErrorMessage(err, "Failed to record temperature reading") });
    }
  },
);

// ─── WHO DQA / DQS Data Quality Assessment (Verification Factor) ─────────────

const createDqaSchema = z.object({
  facilityId: z.number().int().positive(),
  assessmentPeriod: z.string().min(4).max(20),
  antigen: z.string().min(1).max(60),
  recountedRegisterDoses: z.number().int().min(0),
  facilityReportedDoses: z.number().int().min(0),
  districtDhis2Doses: z.number().int().min(0).optional().nullable(),
  qualityIndexScore: z.number().min(0).max(100).optional().nullable(),
  timelinessPercent: z.number().min(0).max(100).optional().nullable(),
  completenessPercent: z.number().min(0).max(100).optional().nullable(),
  findings: z.string().max(4000).optional().nullable(),
  correctiveActions: z.string().max(4000).optional().nullable(),
});

export function computeWhoVerificationFactor(recounted: number, reported: number): {
  verificationFactor: number;
  accuracyRatioPercent: number;
} {
  if (reported <= 0) {
    const vf = recounted === 0 ? 1 : 0;
    return { verificationFactor: vf, accuracyRatioPercent: vf * 100 };
  }
  const vf = Number((recounted / reported).toFixed(4));
  const accuracy = Number(((recounted / reported) * 100).toFixed(2));
  return { verificationFactor: vf, accuracyRatioPercent: accuracy };
}

globalStandardsRouter.get("/dqa", ...auth, async (req: any, res) => {
  try {
    const scope = await getGeoScope(req.dbUser, req.tenantId);
    const rows = await db
      .select()
      .from(dqaAssessments)
      .where(eq(dqaAssessments.tenantId, req.tenantId))
      .orderBy(desc(dqaAssessments.assessedAt))
      .limit(200);
    const filtered = scope.all
      ? rows
      : rows.filter((r) => recordInGeoScope(scope, { facilityId: r.facilityId }));
    res.json(filtered);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to load DQA assessments") });
  }
});

globalStandardsRouter.post(
  "/dqa",
  ...auth,
  requireAnyPermission(["conduct_supervision", "manage_reports", "manage_session_plans", "approve_plans"]),
  async (req: any, res) => {
    try {
      const parsed = createDqaSchema.parse(req.body);
      const scope = await getGeoScope(req.dbUser, req.tenantId);
      if (!scope.all && !recordInGeoScope(scope, { facilityId: parsed.facilityId })) {
        return res.status(403).json({ message: "Forbidden: facility outside your geographic scope" });
      }
      const { verificationFactor, accuracyRatioPercent } = computeWhoVerificationFactor(
        parsed.recountedRegisterDoses,
        parsed.facilityReportedDoses,
      );
      const [created] = await db
        .insert(dqaAssessments)
        .values({
          tenantId: req.tenantId,
          facilityId: parsed.facilityId,
          assessmentPeriod: parsed.assessmentPeriod,
          antigen: parsed.antigen,
          recountedRegisterDoses: parsed.recountedRegisterDoses,
          facilityReportedDoses: parsed.facilityReportedDoses,
          districtDhis2Doses: parsed.districtDhis2Doses ?? null,
          verificationFactor: verificationFactor.toFixed(4),
          accuracyRatioPercent: accuracyRatioPercent.toFixed(2),
          qualityIndexScore: parsed.qualityIndexScore != null ? parsed.qualityIndexScore.toFixed(2) : null,
          timelinessPercent: parsed.timelinessPercent != null ? parsed.timelinessPercent.toFixed(2) : null,
          completenessPercent: parsed.completenessPercent != null ? parsed.completenessPercent.toFixed(2) : null,
          findings: parsed.findings ?? null,
          correctiveActions: parsed.correctiveActions ?? null,
          assessedByUserId: req.dbUser?.id ?? null,
        })
        .returning();
      await logAudit(req, "create_dqa_assessment", "dqa_assessments", null, null, {
        id: created.id,
        facilityId: created.facilityId,
        antigen: created.antigen,
        verificationFactor,
      });
      res.status(201).json(created);
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ message: "Invalid DQA assessment payload", errors: err.errors });
      }
      res.status(500).json({ message: safeErrorMessage(err, "Failed to record DQA assessment") });
    }
  },
);

// ─── SIA Campaign Readiness Persistence ──────────────────────────────────────

const createSiaReadinessSchema = z.object({
  districtId: z.number().int().positive().optional().nullable(),
  campaignName: z.string().min(2).max(200),
  targetAntigen: z.string().min(1).max(80),
  campaignStartDate: z.string().optional().nullable(),
  weekBeforeCampaign: z.number().int().min(0).max(52).default(4),
  overallScorePercent: z.number().min(0).max(100),
  checklistScores: z.record(z.number()).default({}),
  bottlenecks: z.string().max(4000).optional().nullable(),
  correctiveActions: z.string().max(4000).optional().nullable(),
});

globalStandardsRouter.get("/sia/readiness", ...auth, async (req: any, res) => {
  try {
    const rows = await db
      .select()
      .from(siaReadinessAssessments)
      .where(eq(siaReadinessAssessments.tenantId, req.tenantId))
      .orderBy(desc(siaReadinessAssessments.assessedAt))
      .limit(200);
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to load SIA readiness assessments") });
  }
});

globalStandardsRouter.post(
  "/sia/readiness",
  ...auth,
  requireAnyPermission(["manage_session_plans", "create_microplan", "edit_microplan", "conduct_supervision"]),
  async (req: any, res) => {
    try {
      const parsed = createSiaReadinessSchema.parse(req.body);
      const readinessStatus =
        parsed.overallScorePercent >= 80
          ? "ready"
          : parsed.overallScorePercent >= 60
            ? "at_risk"
            : "critical";
      const [created] = await db
        .insert(siaReadinessAssessments)
        .values({
          tenantId: req.tenantId,
          districtId: parsed.districtId ?? null,
          campaignName: parsed.campaignName,
          targetAntigen: parsed.targetAntigen,
          campaignStartDate: parsed.campaignStartDate ? new Date(parsed.campaignStartDate) : null,
          weekBeforeCampaign: parsed.weekBeforeCampaign,
          overallScorePercent: parsed.overallScorePercent.toFixed(2),
          readinessStatus,
          checklistScores: parsed.checklistScores,
          bottlenecks: parsed.bottlenecks ?? null,
          correctiveActions: parsed.correctiveActions ?? null,
          assessedByUserId: req.dbUser?.id ?? null,
        })
        .returning();
      res.status(201).json(created);
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ message: "Invalid SIA readiness payload", errors: err.errors });
      }
      res.status(500).json({ message: safeErrorMessage(err, "Failed to save SIA readiness assessment") });
    }
  },
);

// ─── WHO LQAS & RCA Campaign Verification ────────────────────────────────────

const createLqasSchema = z.object({
  districtId: z.number().int().positive().optional().nullable(),
  campaignName: z.string().min(2).max(200),
  lotName: z.string().min(1).max(160),
  assessmentType: z.enum(["lqas", "rca"]).default("lqas"),
  clustersSampled: z.number().int().min(1).max(50).default(6),
  childrenSampled: z.number().int().min(1).max(500).default(60),
  childrenVaccinated: z.number().int().min(0),
  decisionThresholdMaxUnvaccinated: z.number().int().min(0).max(50).default(3),
  topMissedReasons: z.array(z.string().max(120)).default([]),
  supervisorNotes: z.string().max(4000).optional().nullable(),
});

globalStandardsRouter.get("/sia/lqas", ...auth, async (req: any, res) => {
  try {
    const rows = await db
      .select()
      .from(siaLqasLots)
      .where(eq(siaLqasLots.tenantId, req.tenantId))
      .orderBy(desc(siaLqasLots.assessedAt))
      .limit(200);
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to load WHO LQAS lots") });
  }
});

globalStandardsRouter.post(
  "/sia/lqas",
  ...auth,
  requireAnyPermission(["conduct_supervision", "manage_session_plans", "create_microplan", "edit_microplan"]),
  async (req: any, res) => {
    try {
      const parsed = createLqasSchema.parse(req.body);
      const evaluation = evaluateWhoLqasLot({
        childrenSampled: parsed.childrenSampled,
        childrenVaccinated: parsed.childrenVaccinated,
        decisionThresholdMaxUnvaccinated: parsed.decisionThresholdMaxUnvaccinated,
      });
      const [created] = await db
        .insert(siaLqasLots)
        .values({
          tenantId: req.tenantId,
          districtId: parsed.districtId ?? null,
          campaignName: parsed.campaignName,
          lotName: parsed.lotName,
          assessmentType: parsed.assessmentType,
          clustersSampled: parsed.clustersSampled,
          childrenSampled: parsed.childrenSampled,
          childrenVaccinated: parsed.childrenVaccinated,
          childrenUnvaccinated: evaluation.childrenUnvaccinated,
          decisionThresholdMaxUnvaccinated: parsed.decisionThresholdMaxUnvaccinated,
          passStatus: evaluation.passStatus,
          mopUpRequired: evaluation.mopUpRequired,
          coveragePercent: evaluation.coveragePercent.toFixed(2),
          topMissedReasons: parsed.topMissedReasons,
          supervisorNotes: parsed.supervisorNotes ?? null,
          assessedByUserId: req.dbUser?.id ?? null,
        })
        .returning();
      res.status(201).json(created);
    } catch (err: any) {
      if (err?.name === "ZodError") {
        return res.status(400).json({ message: "Invalid LQAS lot payload", errors: err.errors });
      }
      res.status(500).json({ message: safeErrorMessage(err, "Failed to record WHO LQAS lot") });
    }
  },
);
