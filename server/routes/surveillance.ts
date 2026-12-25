import { safeErrorMessage } from "../errorUtils";
import { Router } from "express";
import { db } from "../db";
import {
  vpdLinelistTemplates,
  tenantVpdConfigurations,
  surveillanceCases,
  labSamples,
  insertSurveillanceCaseSchema,
  insertVpdLinelistTemplateSchema,
  insertTenantVpdConfigurationSchema,
  insertLabSampleSchema,
  populationData
} from "@shared/schema";
import { eq, and, sql, isNotNull } from "drizzle-orm";
import { dispatchNotification } from "../services/uce";
import { isAuthenticated, ensureDbUserFromSession } from "../auth";
import { requireTenant } from "../auth/tenantResolver";
import { requireDbUser } from "../auth/loadDbUser";
import { requireAnyPermission } from "../routes";

const requireSurveillanceWrite = requireAnyPermission([
  "surveillance:manage",
  "surveillance:edit",
  "surveillance:create",
  "reports:edit",
  "admin:all",
]);

export const surveillanceRouter = Router();

// Middleware to ensure user is authenticated and tenant is resolved
surveillanceRouter.use(isAuthenticated, requireTenant, requireDbUser);

// ============================================================================
// VPD LINELIST TEMPLATES
// ============================================================================

surveillanceRouter.get("/templates", async (req: any, res) => {
  try {
    const templates = await db
      .select()
      .from(vpdLinelistTemplates)
      .where(eq(vpdLinelistTemplates.tenantId, req.tenantId));
    res.json(templates);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

surveillanceRouter.post("/templates", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const parsed = insertVpdLinelistTemplateSchema.parse({
      ...req.body,
      tenantId: req.tenantId,
      createdByUserId: req.user?.id,
    });
    const [created] = await db.insert(vpdLinelistTemplates).values(parsed).returning();
    res.json(created);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

surveillanceRouter.patch("/templates/:id", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const { id: _id, tenantId: _tid, createdByUserId: _cb, createdAt: _ca, updatedAt: _ua, ...safeBody } = req.body || {};
    const [updated] = await db
      .update(vpdLinelistTemplates)
      .set({ ...safeBody, updatedAt: new Date() })
      .where(
        and(
          eq(vpdLinelistTemplates.id, req.params.id),
          eq(vpdLinelistTemplates.tenantId, req.tenantId)
        )
      )
      .returning();

    if (!updated) {
      return res.status(404).json({ message: "Template not found" });
    }

    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

surveillanceRouter.delete("/templates/:id", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const [deleted] = await db
      .delete(vpdLinelistTemplates)
      .where(
        and(
          eq(vpdLinelistTemplates.id, req.params.id),
          eq(vpdLinelistTemplates.tenantId, req.tenantId)
        )
      )
      .returning();

    if (!deleted) {
      return res.status(404).json({ message: "Template not found" });
    }

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

// ============================================================================
// TENANT CONFIGURATIONS
// ============================================================================

surveillanceRouter.get("/config", async (req: any, res) => {
  try {
    const configs = await db
      .select()
      .from(tenantVpdConfigurations)
      .where(eq(tenantVpdConfigurations.tenantId, req.tenantId));
    res.json(configs);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

surveillanceRouter.post("/config", async (req: any, res) => {
  try {
    const parsed = insertTenantVpdConfigurationSchema.parse({
      ...req.body,
      tenantId: req.tenantId,
    });
    const [created] = await db
      .insert(tenantVpdConfigurations)
      .values(parsed)
      .onConflictDoUpdate({
        target: [tenantVpdConfigurations.tenantId, tenantVpdConfigurations.disease],
        set: {
          isActive: parsed.isActive,
          targetIncidenceRate: parsed.targetIncidenceRate,
          alertThreshold: parsed.alertThreshold,
          notifyRoles: parsed.notifyRoles,
          updatedAt: new Date()
        }
      })
      .returning();
    res.json(created);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

// ============================================================================
// SURVEILLANCE CASES
// ============================================================================

surveillanceRouter.get("/cases", async (req: any, res) => {
  try {
    const cases = await db
      .select()
      .from(surveillanceCases)
      .where(eq(surveillanceCases.tenantId, req.tenantId));

    const dbUser = req.dbUser!;
    const isFacilityStaff = dbUser.role === "facility_clerk" || dbUser.role === "facility_in_charge" || dbUser.role === "facility_partner";

    if (isFacilityStaff && dbUser.facilityId) {
      cases.forEach(c => {
        if (c.facilityId !== dbUser.facilityId) {
          c.patientName = "De-identified";
          if ((c as any).caretakerName) (c as any).caretakerName = "De-identified";
          if ((c as any).contactPhone) (c as any).contactPhone = "De-identified";
        }
      });
    }

    res.json(cases);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

surveillanceRouter.get("/cases/kpis", async (req: any, res) => {
  try {
    const popResult = await db
      .select({
        total: sql<number>`sum(${populationData.totalPopulation})`,
        under5: sql<number>`sum(${populationData.under5Population})`
      })
      .from(populationData)
      .where(eq(populationData.tenantId, req.tenantId));

    const totalPop = popResult[0]?.total || 0;
    const under5Pop = popResult[0]?.under5 || 0;
    // Proxy for under 15 population if not explicitly available, roughly 40-45% of total in many developing countries,
    // or we can use under5 * 3 as a heuristic. We'll use total * 0.45.
    const under15Pop = Math.round(totalPop * 0.45);

    const cases = await db
      .select()
      .from(surveillanceCases)
      .where(eq(surveillanceCases.tenantId, req.tenantId));

    const afpCases = cases.filter(c => c.disease === "afp" && c.dateOfOnset.getFullYear() === new Date().getFullYear());
    const measlesCases = cases.filter(c => c.disease === "measles" && c.dateOfOnset.getFullYear() === new Date().getFullYear());

    // Non-polio AFP rate = (Total non-polio AFP cases in children < 15 / Total children < 15) * 100,000
    // We assume currently all AFP cases are non-polio unless confirmed as polio, for proxy we use total AFP cases.
    const afpRate = under15Pop > 0 ? ((afpCases.length / under15Pop) * 100000).toFixed(2) : "0.00";
    const measlesRate = totalPop > 0 ? ((measlesCases.length / totalPop) * 100000).toFixed(2) : "0.00";

    res.json({
      totalPopulation: totalPop,
      under15Population: under15Pop,
      afpRate,
      measlesRate,
      totalAfpCases: afpCases.length,
      totalMeaslesCases: measlesCases.length
    });
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

// Population choropleth data (district populations by source for heatmap)
surveillanceRouter.get("/population/choropleth", async (req: any, res) => {
  try {
    const requestedSource = String(req.query.source || "worldpop").toLowerCase();
    const source = ["nso", "hmis", "worldpop", "survey", "community_census"].includes(requestedSource)
      ? requestedSource
      : "worldpop";
    const tenantId = req.tenantId;
    const rows = await db
      .select({
        districtId: populationData.districtId,
        population: sql<number>`COALESCE(SUM(${populationData.totalPopulation}), 0)`.mapWith(Number),
      })
      .from(populationData)
      .where(
        and(
          eq(populationData.tenantId, tenantId),
          eq(populationData.source, source as any),
          isNotNull(populationData.districtId),
        )
      )
      .groupBy(populationData.districtId);
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

surveillanceRouter.get("/cases/epi-curve", async (req: any, res) => {
  // Hoisted helper — function declarations inside blocks are banned in ES modules strict mode (TS1252)
  const getISOWeek = (date: Date): { year: number; week: number } => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const week1 = new Date(d.getFullYear(), 0, 4);
    const week = 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
    return { year: d.getFullYear(), week };
  };

  try {
    const cases = await db
      .select()
      .from(surveillanceCases)
      .where(eq(surveillanceCases.tenantId, req.tenantId));

    // Build last 16 ISO epi-weeks
    const now = new Date();
    const buckets: Record<string, { week: string; afp: number; measles: number; nnt: number; yellow_fever: number; other: number }> = {};
    for (let i = 15; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i * 7);
      const { year, week } = getISOWeek(d);
      const label = `W${String(week).padStart(2, "0")}/${String(year).slice(2)}`;
      if (!buckets[label]) buckets[label] = { week: label, afp: 0, measles: 0, nnt: 0, yellow_fever: 0, other: 0 };
    }

    cases.forEach((c) => {
      const { year, week } = getISOWeek(c.dateOfOnset);
      const label = `W${String(week).padStart(2, "0")}/${String(year).slice(2)}`;
      if (buckets[label]) {
        const d = c.disease as string;
        if (["afp", "measles", "nnt", "yellow_fever"].includes(d)) (buckets[label] as any)[d]++;
        else buckets[label].other++;
      }
    });

    res.json(Object.values(buckets));
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});


surveillanceRouter.post("/cases", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const parsed = insertSurveillanceCaseSchema.parse({
      ...req.body,
      tenantId: req.tenantId,
      investigatorUserId: req.user?.id,
    });

    const [created] = await db.insert(surveillanceCases).values(parsed).returning();

    // Check if this disease triggers real-time notifications
    const [config] = await db
      .select()
      .from(tenantVpdConfigurations)
      .where(
        and(
          eq(tenantVpdConfigurations.tenantId, req.tenantId),
          eq(tenantVpdConfigurations.disease, created.disease)
        )
      );

    if (config?.isActive && (config.notifyRoles as any[])?.length > 0) {
      // Dispatch omnichannel alerts via UCE (non-blocking)
      const onsetDateStr = created.dateOfOnset
        ? new Date(created.dateOfOnset).toISOString().split("T")[0]
        : "unknown";
      const messageBody = `VPD ALERT: New suspected ${created.disease.toUpperCase()} case reported at Facility ID ${created.facilityId}. Case ID: ${created.id}. Date of Onset: ${onsetDateStr}.`;

      dispatchNotification({
        tenantId: req.tenantId,
        recipientId: "broadcaster",
        messageType: "vpd_alert",
        templateName: "vpd_alert",
        templateData: {
          roles: config.notifyRoles as string[],
          message: messageBody,
          facilityId: created.facilityId,
          caseId: created.id,
          disease: created.disease,
        },
      } as any).catch((err: any) => {
        console.error("[surveillance] Failed to dispatch VPD alert via UCE:", err?.message || err);
      });
    }

    res.json(created);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

surveillanceRouter.patch("/cases/:id", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const { id: _id, tenantId: _tid, createdByUserId: _cb, createdAt: _ca, updatedAt: _ua, ...safeBody } = req.body || {};
    const updateData: Record<string, any> = { ...safeBody, updatedAt: new Date() };
    if (updateData.dateOfOnset) updateData.dateOfOnset = new Date(updateData.dateOfOnset);
    if (updateData.dateReported) updateData.dateReported = new Date(updateData.dateReported);
    if (updateData.investigationDate) updateData.investigationDate = new Date(updateData.investigationDate);

    const [updated] = await db
      .update(surveillanceCases)
      .set(updateData)
      .where(
        and(
          eq(surveillanceCases.id, req.params.id),
          eq(surveillanceCases.tenantId, req.tenantId)
        )
      )
      .returning();

    if (!updated) {
      return res.status(404).json({ message: "Case not found" });
    }

    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

surveillanceRouter.delete("/cases/:id", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const [deleted] = await db
      .delete(surveillanceCases)
      .where(
        and(
          eq(surveillanceCases.id, req.params.id),
          eq(surveillanceCases.tenantId, req.tenantId)
        )
      )
      .returning();

    if (!deleted) {
      return res.status(404).json({ message: "Case not found" });
    }

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

// ============================================================================
// LAB SAMPLES
// ============================================================================

surveillanceRouter.get("/cases/:caseId/samples", async (req: any, res) => {
  try {
    const [parentCase] = await db
      .select({ id: surveillanceCases.id })
      .from(surveillanceCases)
      .where(and(eq(surveillanceCases.id, req.params.caseId), eq(surveillanceCases.tenantId, req.tenantId)));
    if (!parentCase) return res.status(404).json({ message: "Case not found or access denied" });
    const samples = await db
      .select()
      .from(labSamples)
      .where(eq(labSamples.caseId, req.params.caseId));
    res.json(samples);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});

surveillanceRouter.post("/cases/:caseId/samples", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const [parentCase] = await db
      .select({ id: surveillanceCases.id })
      .from(surveillanceCases)
      .where(and(eq(surveillanceCases.id, req.params.caseId), eq(surveillanceCases.tenantId, req.tenantId)));
    if (!parentCase) return res.status(404).json({ message: "Case not found or access denied" });
    const parsed = insertLabSampleSchema.parse({
      ...req.body,
      caseId: req.params.caseId,
    });
    const [created] = await db.insert(labSamples).values(parsed).returning();
    res.json(created);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

surveillanceRouter.patch("/samples/:id", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const [existing] = await db
      .select({ id: labSamples.id })
      .from(labSamples)
      .innerJoin(surveillanceCases, eq(labSamples.caseId, surveillanceCases.id))
      .where(
        and(
          eq(labSamples.id, req.params.id),
          eq(surveillanceCases.tenantId, req.tenantId)
        )
      );

    if (!existing) {
      return res.status(404).json({ message: "Lab sample not found or access denied" });
    }

    const { id: _id, caseId: _cid, createdAt: _ca, updatedAt: _ua, ...safeBody } = req.body || {};
    const [updated] = await db
      .update(labSamples)
      .set({ ...safeBody, updatedAt: new Date() })
      .where(eq(labSamples.id, req.params.id))
      .returning();

    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
});

surveillanceRouter.delete("/samples/:id", requireSurveillanceWrite, async (req: any, res) => {
  try {
    const [existing] = await db
      .select({ id: labSamples.id })
      .from(labSamples)
      .innerJoin(surveillanceCases, eq(labSamples.caseId, surveillanceCases.id))
      .where(
        and(
          eq(labSamples.id, req.params.id),
          eq(surveillanceCases.tenantId, req.tenantId)
        )
      );

    if (!existing) {
      return res.status(404).json({ message: "Lab sample not found or access denied" });
    }

    await db.delete(labSamples).where(eq(labSamples.id, req.params.id));
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "An unexpected error occurred") });
  }
});
