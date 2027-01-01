/**
 * Server-Side Sync Service
 *
 * Implements the bi-directional sync protocol used by the VaxPlan offline clients.
 *
 * Protocol summary:
 *   PULL — GET /api/sync/pull?since=<ISO>&tenantId=<id>
 *     Returns all records modified since `since` for the tenant.
 *     If `since` is omitted → full national replica download.
 *
 *   PUSH — POST /api/sync/batch
 *     Accepts an array of OutboxItem mutations. Applies each to Postgres.
 *     Returns per-item success/failure results.
 *     On conflict: server version wins (last-writer-wins), conflict is logged.
 */

import { db } from "../db";
import { storage } from "../storage";
import {
  facilities,
  villages,
  clients,
  clientVaccinations,
  sessionPlans,
  budgetItems,
  stockTransactions,
  monthlyReports,
  populationData,
  provinces,
  districts,
  regions,
  vaccineConfigurations,
  auditLogs,
  llgs,
  sessionDayPlans,
  sessionVillages,
  mobilizationActivities,
  microplans,
  supervisionVisits,
  supervisionChecklistTemplates,
  facilityCatchments,
  coldChainEquipment,
  chvProfiles,
  facilityStaff,
} from "@shared/schema";
import { eq, and, gt, sql, inArray, or, isNull } from "drizzle-orm";
import { canonicalizePerAntigen, normalizeStockVaccineName } from "@shared/vaccineSchedule";
import { checkProximityAndPopulation } from "./proximityCheck";
import { classifySyncMutationRoute } from "./syncMutationRoute";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface OutboxMutation {
  id: number;                        // outbox item id on the client
  tenantId: string;
  entityType: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;                       // e.g. "/api/clients"
  body?: string;                     // JSON string
  localId?: string;
  serverId?: string | number;
  retries: number;
}

export interface MutationResult {
  outboxId: number;
  success: boolean;
  error?: string;
  serverId?: string | number;
  /**
   * Set by the mark-done sync handler when the queued perAntigen payload
   * contained codes outside the tenant's configured vaccine schedule.
   * The client surfaces a warning toast so health workers know their counts
   * went into an "unmapped" bucket and need a schedule refresh / app update.
   */
  unmappedAntigenCodes?: string[];
  /**
   * Task #181 — Set by the session PATCH outbox-replay handler when the
   * queued edit would have triggered a proximity/population warning had
   * it been issued online. We still apply the edit (the clerk already
   * committed it offline and we can't lose the work), but pass the
   * warnings back so the client can show a toast asking them to review.
   */
  proximityWarnings?: string[];
  proximityNearbySessions?: any[];
}

export interface PullPayload {
  serverTime: string;
  databaseFingerprint?: string;
  regions?: any[];
  provinces?: any[];
  districts?: any[];
  llgs?: any[];
  facilities?: any[];
  villages?: any[];
  clients?: any[];
  clientVaccinations?: any[];
  sessionPlans?: any[];
  sessionDayPlans?: any[];
  stockTransactions?: any[];
  monthlyReports?: any[];
  populationData?: any[];
  vaccineConfigs?: any[];
  budgetItems?: any[];
  mobilizationActivities?: any[];
  microplans?: any[];
  supervisionVisits?: any[];
  supervisionTemplates?: any[];
  catchments?: any[];
  coldChainEquipment?: any[];
  chvProfiles?: any[];
  facilityStaff?: any[];
}

// ─── PULL — server → client ───────────────────────────────────────────────────

/**
 * Returns all records for a tenant modified since a given timestamp.
 * If `since` is null, returns the full dataset (initial sync).
 */
export async function pullChanges(
  tenantId: string,
  since: Date | null,
): Promise<PullPayload> {

  /*
  // Original Code: Mismatched tenant filter that checks table.updatedAt on all tables.
  // This fails and throws database errors for tables that do not have an updatedAt column in Postgres.
  // Also, llgs were not included in the sync payload.
  const tenantFilter = (table: any) =>
    since
      ? and(eq(table.tenantId, tenantId), gt(table.updatedAt, since))
      : eq(table.tenantId, tenantId);

  const [
    regionsData,
    provincesData,
    districtsData,
    facilitiesData,
    villagesData,
    clientsData,
    vaccinationsData,
    sessionPlansData,
    stockData,
    reportsData,
    popData,
    vaccineConfigsData,
  ] = await Promise.all([
    db.select().from(regions).where(tenantFilter(regions)),
    db.select().from(provinces).where(tenantFilter(provinces)),
    db.select().from(districts).where(tenantFilter(districts)),
    db.select().from(facilities).where(tenantFilter(facilities)),
    db.select().from(villages).where(tenantFilter(villages)),
    db.select().from(clients).where(tenantFilter(clients)),
    db.select().from(clientVaccinations).where(tenantFilter(clientVaccinations)),
    db.select().from(sessionPlans).where(tenantFilter(sessionPlans)),
    db.select().from(stockTransactions).where(tenantFilter(stockTransactions)),
    db.select().from(monthlyReports).where(tenantFilter(monthlyReports)),
    db.select().from(populationData).where(tenantFilter(populationData)),
    db.select().from(vaccineConfigurations).where(tenantFilter(vaccineConfigurations)),
  ]);
  */

  const tenantFilter = (table: any) => {
    if (!since) return eq(table.tenantId, tenantId);
    const timeCol = table.updatedAt || table.createdAt;
    if (timeCol) {
      return and(eq(table.tenantId, tenantId), gt(timeCol, since));
    }
    return eq(table.tenantId, tenantId);
  };

  /*
  // Original Code commented out for backward-compatibility:
  // Synced clients were pulled as raw rows from the clients table, without resolved
  // geographic names, which meant offline tables lacked province/district names.
  const [
    regionsData,
    provincesData,
    districtsData,
    llgsData,
    facilitiesData,
    villagesData,
    clientsData,
    vaccinationsData,
    sessionPlansData,
    sessionDayPlansData,
    budgetItemsData,
    mobilizationActivitiesData,
    stockData,
    reportsData,
    popData,
    vaccineConfigsData,
  ] = await Promise.all([
    db.select().from(regions).where(tenantFilter(regions)),
    db.select().from(provinces).where(tenantFilter(provinces)),
    db.select().from(districts).where(tenantFilter(districts)),
    db.select().from(llgs).where(tenantFilter(llgs)),
    db.select().from(facilities).where(tenantFilter(facilities)),
    db.select().from(villages).where(tenantFilter(villages)),
    db.select().from(clients).where(tenantFilter(clients)),
    db.select().from(clientVaccinations).where(tenantFilter(clientVaccinations)),
    db.select().from(sessionPlans).where(tenantFilter(sessionPlans)),
    db.select().from(sessionDayPlans).where(tenantFilter(sessionDayPlans)),
    db.select().from(budgetItems).where(tenantFilter(budgetItems)),
    db.select().from(mobilizationActivities).where(tenantFilter(mobilizationActivities)),
    db.select().from(stockTransactions).where(tenantFilter(stockTransactions)),
    db.select().from(monthlyReports).where(tenantFilter(monthlyReports)),
    db.select().from(populationData).where(tenantFilter(populationData)),
    db.select().from(vaccineConfigurations).where(tenantFilter(vaccineConfigurations)),
  ]);
  */

  // Updated Code:
  // Performs the clients pull query by joining with geographic tables (facilities, districts,
  // provinces, and villages) to resolve and return administrative names, so offline caches
  // can correctly render province and district columns.
  // Safe query executor helper: catches missing columns or unmigrated schema errors
  // gracefully and logs a warning instead of failing the entire pull request with HTTP 500.
  const safeQuery = async <T>(tableName: string, queryFn: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await queryFn();
    } catch (err: any) {
      console.warn(`[SyncService] safeQuery warning for table '${tableName}': ${err?.message || err}`);
      return [];
    }
  };

  const [
    regionsData,
    provincesData,
    districtsData,
    llgsData,
    facilitiesData,
    villagesData,
    clientsRawData,
    vaccinationsData,
    sessionPlansData,
    sessionDayPlansData,
    budgetItemsData,
    mobilizationActivitiesData,
    stockData,
    reportsData,
    popData,
    vaccineConfigsData,
    microplansData,
    supervisionVisitsData,
    supervisionTemplatesData,
    catchmentsData,
    coldChainData,
    chvProfilesData,
    facilityStaffData,
  ] = await Promise.all([
    safeQuery("regions", () => db.select().from(regions).where(tenantFilter(regions))),
    safeQuery("provinces", () => db.select().from(provinces).where(tenantFilter(provinces))),
    safeQuery("districts", () => db.select().from(districts).where(tenantFilter(districts))),
    safeQuery("llgs", () => db.select().from(llgs).where(tenantFilter(llgs))),
    safeQuery("facilities", () => db.select().from(facilities).where(tenantFilter(facilities))),
    safeQuery("villages", () => db.select().from(villages).where(and(tenantFilter(villages), or(eq(villages.isActive, true), isNull(villages.isActive))))),
    safeQuery("clients", () =>
      db.select({
        client: clients,
        _geoProvinceId: districts.provinceId,
        _geoProvinceName: provinces.name,
        _geoDistrictId: facilities.districtId,
        _geoDistrictName: districts.name,
        _geoVillageName: villages.name,
      })
      .from(clients)
      .leftJoin(facilities, eq(facilities.id, clients.facilityId))
      .leftJoin(districts, eq(districts.id, facilities.districtId))
      .leftJoin(provinces, eq(provinces.id, districts.provinceId))
      .leftJoin(villages, eq(villages.id, clients.villageId))
      .where(tenantFilter(clients))
    ),
    safeQuery("clientVaccinations", () => db.select().from(clientVaccinations).where(tenantFilter(clientVaccinations))),
    safeQuery("sessionPlans", () => db.select().from(sessionPlans).where(tenantFilter(sessionPlans))),
    safeQuery("sessionDayPlans", () => db.select().from(sessionDayPlans).where(tenantFilter(sessionDayPlans))),
    safeQuery("budgetItems", () => db.select().from(budgetItems).where(tenantFilter(budgetItems))),
    safeQuery("mobilizationActivities", () => db.select().from(mobilizationActivities).where(tenantFilter(mobilizationActivities))),
    safeQuery("stockTransactions", () => db.select().from(stockTransactions).where(tenantFilter(stockTransactions))),
    safeQuery("monthlyReports", () => db.select().from(monthlyReports).where(tenantFilter(monthlyReports))),
    safeQuery("populationData", () => db.select().from(populationData).where(tenantFilter(populationData))),
    safeQuery("vaccineConfigurations", () => db.select().from(vaccineConfigurations).where(tenantFilter(vaccineConfigurations))),
    safeQuery("microplans", () => db.select().from(microplans).where(tenantFilter(microplans))),
    safeQuery("supervisionVisits", () => db.select().from(supervisionVisits).where(tenantFilter(supervisionVisits))),
    safeQuery("supervisionChecklistTemplates", () => db.select().from(supervisionChecklistTemplates).where(tenantFilter(supervisionChecklistTemplates))),
    safeQuery("facilityCatchments", () => db.select().from(facilityCatchments).where(tenantFilter(facilityCatchments))),
    safeQuery("coldChainEquipment", () => db.select().from(coldChainEquipment).where(tenantFilter(coldChainEquipment))),
    safeQuery("chvProfiles", () => db.select().from(chvProfiles).where(tenantFilter(chvProfiles))),
    safeQuery("facilityStaff", () => db.select().from(facilityStaff).where(tenantFilter(facilityStaff))),
  ]);

  const clientsData = clientsRawData.map(({ client, ...geo }: any) => ({
    ...client,
    ...geo,
  }));

  let databaseFingerprint = "empty";
  try {
    const firstVillage = await db
      .select({ id: villages.id, createdAt: villages.createdAt })
      .from(villages)
      .where(eq(villages.tenantId, tenantId))
      .orderBy(villages.id)
      .limit(1);
    if (firstVillage.length > 0) {
      databaseFingerprint = `${firstVillage[0].id}|${firstVillage[0].createdAt ? new Date(firstVillage[0].createdAt).getTime() : 0}`;
    }
  } catch (err: any) {
    console.warn("[syncService] Failed to read firstVillage for fingerprint:", err?.message || err);
  }

  return {
    serverTime: new Date().toISOString(),
    databaseFingerprint,
    regions: regionsData,
    provinces: provincesData,
    districts: districtsData,
    llgs: llgsData,
    facilities: facilitiesData,
    villages: villagesData,
    clients: clientsData,
    clientVaccinations: vaccinationsData,
    sessionPlans: sessionPlansData,
    sessionDayPlans: sessionDayPlansData,
    budgetItems: budgetItemsData,
    mobilizationActivities: mobilizationActivitiesData,
    stockTransactions: stockData,
    monthlyReports: reportsData,
    populationData: popData,
    vaccineConfigs: vaccineConfigsData,
    microplans: microplansData,
    supervisionVisits: supervisionVisitsData,
    supervisionTemplates: supervisionTemplatesData,
    catchments: catchmentsData,
    coldChainEquipment: coldChainData,
    chvProfiles: chvProfilesData,
    facilityStaff: facilityStaffData,
  };
}

// ─── PUSH — client → server (batch apply) ────────────────────────────────────

/**
 * Applies a batch of offline mutations to the database.
 * Each mutation is applied independently — partial success is allowed.
 *
 * Security: tenantId in each mutation is always overridden with the
 * authenticated tenant from the session (never trusted from client payload).
 */
export async function batchMutate(
  tenantId: string,
  mutations: OutboxMutation[],
  performedById: string | null,
): Promise<MutationResult[]> {
  const results: MutationResult[] = [];

  for (const mutation of mutations) {
    // Task #181 — hoisted so the session PATCH replay branch can populate
    // them and the common results.push at the bottom can attach them.
    let proximityWarnings: string[] | undefined;
    let proximityNearby: any[] | undefined;

    try {
      const body = mutation.body ? JSON.parse(mutation.body) : {};
      // Always stamp the server's tenantId — never trust client-provided tenantId
      const payload = { ...body, tenantId };

      // Strip client-generated temporary id on POST for tables with Postgres identity columns
      if (mutation.method === "POST" && !mutation.url.startsWith("/api/clients")) {
        delete (payload as any).id;
      }

      let serverId: string | number | undefined;
      const clientRoute = classifySyncMutationRoute(mutation.url);

      if (clientRoute.kind === "client-vaccination" || clientRoute.kind === "client-vaccination-batch") {
        if (mutation.method !== "POST") {
          throw new Error(`${clientRoute.kind}: unsupported method ${mutation.method}`);
        }
        const client = await storage.getClient(tenantId, clientRoute.clientId);
        if (!client) throw new Error(`${clientRoute.kind}: client ${clientRoute.clientId} not found`);

        const doses = clientRoute.kind === "client-vaccination-batch" ? body : [body];
        if (!Array.isArray(doses) || doses.length === 0) {
          throw new Error(`${clientRoute.kind}: expected at least one vaccination dose`);
        }

        const insertedIds: number[] = [];
        for (const dose of doses) {
          if (!dose || typeof dose !== "object" || Array.isArray(dose)) {
            throw new Error(`${clientRoute.kind}: invalid vaccination payload`);
          }
          const vaccination = await storage.createClientVaccination(tenantId, {
            ...dose,
            tenantId,
            clientId: clientRoute.clientId,
            administeredByUserId: performedById,
          } as any);
          insertedIds.push(vaccination.id);
        }
        // A batch result has one legacy serverId field; use the first row for
        // audit compatibility while the full batch has already been persisted.
        serverId = insertedIds[0];

      } else if (clientRoute.kind === "client") {
        if (mutation.method === "POST") {
          const client = await storage.createClient(tenantId, payload);
          serverId = client.id;
        } else if (mutation.method === "PATCH" || mutation.method === "PUT") {
          const clientId = mutation.serverId ?? mutation.localId ?? mutation.url.split("/").pop();
          if (!clientId) throw new Error("client update: missing client id");
          await storage.updateClient(tenantId, String(clientId), payload);
          serverId = clientId;
        }

      } else if (mutation.url.includes("/vaccinations") || mutation.url.startsWith("/api/client-vaccinations")) {
        if (mutation.method === "POST") {
          const vac = await storage.createClientVaccination(tenantId, payload);
          serverId = vac.id;
        }

      } else if (mutation.url.startsWith("/api/stock-transactions") || mutation.url.startsWith("/api/stock/transaction")) {
        /* ORIGINAL CODE:
        if (mutation.method === "POST") {
          const tx = await storage.createStockTransaction(tenantId, payload);
          serverId = tx.id;
        }
        */

        // EXPLANATION OF CHANGE:
        // 1. The client registers stock card entries via both `/api/stock-transactions` and `/api/stock/transaction` depending on the route.
        // 2. We coerce string dates (expiryDate, transactionDate) to native JavaScript Date objects to satisfy Postgres/Drizzle type checks.
        // 3. We also support the `DELETE` method when reverting stock ledger entries while offline.
        if (mutation.method === "POST") {
          const txPayload = {
            ...payload,
            vaccineName: payload.vaccineName ? normalizeStockVaccineName(payload.vaccineName) : undefined,
            expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : undefined,
            transactionDate: payload.transactionDate ? new Date(payload.transactionDate) : new Date(),
          };
          const tx = await storage.createStockTransaction(tenantId, txPayload);
          serverId = tx.id;
        } else if (mutation.method === "DELETE") {
          // If transaction ID is in URL or serverId
          let txId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!txId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              txId = Number(lastPart);
            }
          }
          if (txId) {
            await storage.deleteStockTransaction(tenantId, txId);
            serverId = txId;
          }
        }

      } else if (mutation.url.startsWith("/api/monthly-reports")) {
        if (mutation.method === "POST") {
          const report = await storage.createMonthlyReport(tenantId, {
            ...payload,
            submittedById: performedById,
          });
          serverId = report.id;
        }

      /* Original Code: Only mapped session-plans / sessions in sync push
      } else if (mutation.url.startsWith("/api/session-plans") || mutation.url.startsWith("/api/sessions")) {
        if (mutation.method === "POST") {
          const plan = await storage.createSessionPlan(tenantId, payload);
          serverId = plan.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          await storage.updateSessionPlan(tenantId, Number(mutation.serverId), payload);
          serverId = mutation.serverId;
        }
      */
      // Updated Code: Mapped both session-plans/sessions and session-day-plans/sessionDayPlans for comprehensive sync support
      } else if (/^\/api\/sessions\/\d+\/mark-done\/?$/.test(mutation.url)) {
        // Outbox replay for a session marked done while offline.
        // Mirrors POST /api/sessions/:id/mark-done in routes.ts: validates
        // perAntigen against the tenant's vaccine schedule, splits unknown
        // codes into an "unmapped" bucket, and reports them back so the
        // client can surface a warning toast (Task #106).
        const m = mutation.url.match(/^\/api\/sessions\/(\d+)\/mark-done/);
        const sessionId = m ? Number(m[1]) : NaN;
        if (!Number.isFinite(sessionId)) {
          throw new Error(`mark-done: invalid session id in URL ${mutation.url}`);
        }
        const old = await storage.getSessionPlan(tenantId, sessionId);
        if (!old) throw new Error(`mark-done: session ${sessionId} not found`);
        const rawPerAntigen =
          payload.perAntigen && typeof payload.perAntigen === "object"
            ? (payload.perAntigen as Record<string, unknown>)
            : {};
        const tenantConfigs = await storage.getCatalogueScheduleDoses(tenantId);
        const { perAntigen, perAntigenUnmapped, unmappedCodes } =
          canonicalizePerAntigen(rawPerAntigen, tenantConfigs);
        const totals = Number(
          payload.totals != null
            ? payload.totals
            : Object.values(perAntigen).reduce((s: number, n: any) => s + Number(n || 0), 0)
              + Object.values(perAntigenUnmapped).reduce((s: number, n: any) => s + Number(n || 0), 0),
        );
        const vc: Record<string, any> = {
          totals: Number.isFinite(totals) && totals >= 0 ? totals : 0,
          perAntigen,
          actualDate: payload.actualDate || new Date().toISOString(),
          note: payload.note ?? null,
        };
        if (unmappedCodes.length > 0) {
          vc.perAntigenUnmapped = perAntigenUnmapped;
        }
        const updated = await storage.updateSessionPlan(tenantId, sessionId, {
          status: "completed",
          isAchieved: true,
          completedAt: new Date() as any,
          vaccinatedCounts: vc as any,
        } as any);
        if (!updated) throw new Error(`mark-done: session ${sessionId} not found on update`);
        serverId = sessionId;
        if (unmappedCodes.length > 0) {
          try {
            await db.insert(auditLogs).values({
              tenantId,
              userId: performedById ?? "offline-sync",
              action: "mark_done_unmapped_antigens",
              entityType: "session_plan",
              entityId: sessionId,
              newValue: { unmappedCodes, perAntigenUnmapped, source: "offline_outbox" },
            } as any);
          } catch {
            /* audit failure shouldn't block the mutation result */
          }
          console.warn(
            `[sync/mark-done] session ${sessionId} (tenant ${tenantId}) replayed with antigen codes outside the configured schedule:`,
            unmappedCodes,
          );
        }
        results.push({
          outboxId: mutation.id,
          success: true,
          serverId,
          unmappedAntigenCodes: unmappedCodes,
        });
        continue;

      } else if (mutation.url.startsWith("/api/session-plans") || mutation.url.startsWith("/api/sessions")) {
        if (mutation.method === "POST") {
          const plan = await storage.createSessionPlan(tenantId, payload);
          serverId = plan.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          // Task #163 — Offline-aware PATCH replay must also reconcile
          // session_villages when the queued payload carries a villageIds
          // array. Without this, a clerk who added/removed villages while
          // offline would silently lose those edits after sync, because
          // updateSessionPlan only touches the session_plans row.
          const incomingVillageIds = (payload as any)?.villageIds;
          const overrideFlag = (payload as any)?.override === true;
          const planPayload: any = { ...payload };
          delete planPayload.villageIds;
          delete planPayload.override;
          const sessionId = Number(mutation.serverId);

          // Task #181 — Re-run the same proximity/population guard that
          // PATCH /api/sessions/:id runs online. The online path rejects
          // with HTTP 409; we cannot reject here because the clerk already
          // committed this edit offline and discarding it would silently
          // lose work. Instead, we apply the edit and pass the warnings
          // back through MutationResult.proximityWarnings so the client
          // can surface a review-toast on the next sync. Skip when the
          // queued payload carried override:true (the clerk consciously
          // bypassed the warning while offline).
          if (!overrideFlag) {
            try {
              const oldSession = await storage.getSessionPlan(tenantId, sessionId);
              const effectiveDate =
                (payload as any).scheduledDate ?? oldSession?.scheduledDate;
              if (oldSession && effectiveDate) {
                const villageIdsForCheck = Array.isArray(incomingVillageIds)
                  ? incomingVillageIds
                      .map((x: any) => Number(x))
                      .filter((n: number) => Number.isFinite(n) && n > 0)
                  : undefined;
                const prox = await checkProximityAndPopulation(tenantId, {
                  facilityId: oldSession.facilityId,
                  scheduledDate: effectiveDate as any,
                  targetPopulation: Number(
                    (payload as any).targetPopulation ??
                      oldSession.targetPopulation ??
                      0,
                  ),
                  villageIds: villageIdsForCheck,
                  excludeSessionId: sessionId,
                });
                proximityWarnings = prox.warnings;
                proximityNearby = prox.nearbySessions;
              }
            } catch (proxErr) {
              // Don't block the replay on a proximity-check failure;
              // we still want the queued edit applied. Log and move on.
              console.warn(
                `[sync] proximity check failed for session ${sessionId} (tenant ${tenantId}):`,
                proxErr,
              );
            }
          }

          await storage.updateSessionPlan(tenantId, sessionId, planPayload);
          serverId = mutation.serverId;
          if (Array.isArray(incomingVillageIds)) {
            const sanitized = Array.from(new Set(
              incomingVillageIds
                .map((x: any) => Number(x))
                .filter((n: number) => Number.isFinite(n) && n > 0),
            )) as number[];
            let validIds: number[] = [];
            if (sanitized.length > 0) {
              const tenantVillages = await db
                .select({ id: villages.id })
                .from(villages)
                .where(and(eq(villages.tenantId, tenantId), inArray(villages.id, sanitized)));
              validIds = tenantVillages.map((v) => v.id);
            }
            const existingRows = await db
              .select({ villageId: sessionVillages.villageId })
              .from(sessionVillages)
              .where(and(
                eq(sessionVillages.tenantId, String(tenantId)),
                eq(sessionVillages.sessionId, sessionId),
              ));
            const before = existingRows.map((r) => r.villageId);
            const beforeSet = new Set(before);
            const afterSet = new Set(validIds);
            const toAdd = validIds.filter((id) => !beforeSet.has(id));
            const toRemove = before.filter((id) => !afterSet.has(id));
            if (toRemove.length > 0) {
              await db
                .delete(sessionVillages)
                .where(and(
                  eq(sessionVillages.tenantId, String(tenantId)),
                  eq(sessionVillages.sessionId, sessionId),
                  inArray(sessionVillages.villageId, toRemove),
                ));
            }
            if (toAdd.length > 0) {
              const baseIdx = before.length;
              await db.insert(sessionVillages).values(
                toAdd.map((vid, idx) => ({
                  tenantId,
                  sessionId,
                  villageId: vid,
                  orderIndex: baseIdx + idx,
                })),
              );
            }
          }
        }

      } else if (mutation.url.includes("/api/session-day-plans") || mutation.url.includes("/api/sessionDayPlans")) {
        if (mutation.method === "POST") {
          if (Array.isArray(payload.items)) {
            for (const item of payload.items) {
              await storage.createSessionDayPlan(tenantId, { ...item, tenantId });
            }
            serverId = "bulk-day-plans";
          } else {
            const dayPlan = await storage.createSessionDayPlan(tenantId, payload);
            serverId = dayPlan.id;
          }
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          await storage.updateSessionDayPlan(tenantId, Number(mutation.serverId), payload);
          serverId = mutation.serverId;
        } else if (mutation.method === "DELETE") {
          let dayPlanId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!dayPlanId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              dayPlanId = Number(lastPart);
            }
          }
          if (dayPlanId) {
            await storage.deleteSessionDayPlan(tenantId, dayPlanId);
            serverId = dayPlanId;
          }
        }

      } else if (mutation.url.startsWith("/api/budget-items")) {
        if (mutation.method === "POST") {
          if (Array.isArray(payload.items)) {
            for (const item of payload.items) {
              await storage.createBudgetItem(tenantId, { ...item, tenantId });
            }
            serverId = "bulk-budget-items";
          } else {
            const item = await storage.createBudgetItem(tenantId, payload);
            serverId = item.id;
          }
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          await storage.updateBudgetItem(tenantId, Number(mutation.serverId), payload);
          serverId = mutation.serverId;
        } else if (mutation.method === "DELETE") {
          let itemId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!itemId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              itemId = Number(lastPart);
            }
          }
          if (itemId) {
            await storage.deleteBudgetItem(tenantId, itemId);
            serverId = itemId;
          }
        }
      } else if (mutation.url.startsWith("/api/mobilization")) {
        if (mutation.method === "POST") {
          const activity = await storage.createMobilizationActivity(tenantId, payload);
          serverId = activity.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          await storage.updateMobilizationActivity(tenantId, Number(mutation.serverId), payload);
          serverId = mutation.serverId;
        } else if (mutation.method === "DELETE") {
          let activityId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!activityId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              activityId = Number(lastPart);
            }
          }
          if (activityId) {
            await db.delete(mobilizationActivities).where(and(eq(mobilizationActivities.id, activityId), eq(mobilizationActivities.tenantId, tenantId)));
            serverId = activityId;
          }
        }
      } else if (mutation.url.startsWith("/api/villages")) {
        if (mutation.method === "POST") {
          const village = await storage.createVillage(tenantId, payload);
          serverId = village.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          const village = await storage.updateVillage(tenantId, Number(mutation.serverId), payload);
          serverId = village?.id;
        } else if (mutation.method === "DELETE") {
          let villageId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!villageId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              villageId = Number(lastPart);
            }
          }
          if (villageId) {
            await storage.deleteVillage(tenantId, villageId);
            serverId = villageId;
          }
        }

      } else if (mutation.url.startsWith("/api/facilities")) {
        if (mutation.method === "POST") {
          const fac = await storage.createFacility(tenantId, payload);
          serverId = fac.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          const fac = await storage.updateFacility(tenantId, Number(mutation.serverId), payload);
          serverId = fac?.id;
        } else if (mutation.method === "DELETE") {
          let facId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!facId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              facId = Number(lastPart);
            }
          }
          if (facId) {
            await storage.deleteFacility(tenantId, facId);
            serverId = facId;
          }
        }

      } else if (mutation.url.startsWith("/api/microplans")) {
        if (payload?.status && payload.status !== "draft") throw new Error("Offline plan edits cannot approve or submit plans. Use the approval workflow.");
        if (mutation.method === "POST") {
          const { id: _tempId, tenantId: _t, ...cleanPayload } = payload || {};
          const facId = cleanPayload.facilityId ? Number(cleanPayload.facilityId) : null;
          const planYear = cleanPayload.year ? Number(cleanPayload.year) : new Date().getFullYear();
          const planQuarter = cleanPayload.quarter ? Number(cleanPayload.quarter) : Math.ceil((new Date().getMonth() + 1) / 3);
          const planType = cleanPayload.planType || "facility_routine";
          const planName = cleanPayload.name || (facId ? `Facility Routine Microplan Q${planQuarter} ${planYear}` : `Microplan ${planYear}`);

          let existingPlan: any = null;
          if (facId) {
            const [found] = await db.select().from(microplans).where(and(
              eq(microplans.tenantId, tenantId),
              eq(microplans.facilityId, facId),
              eq(microplans.year, planYear),
              eq(microplans.quarter, planQuarter),
              eq(microplans.planType, planType)
            )).limit(1);
            existingPlan = found;
          }

          if (existingPlan) {
            await storage.updateMicroplan(tenantId, existingPlan.id, {
              ...cleanPayload,
              name: planName,
              facilityId: facId ?? undefined,
              year: planYear,
              quarter: planQuarter,
              planType,
            });
            serverId = existingPlan.id;
          } else {
            const plan = await storage.createMicroplan(tenantId, {
              ...cleanPayload,
              name: planName,
              facilityId: facId ?? undefined,
              year: planYear,
              quarter: planQuarter,
              planType,
              status: cleanPayload.status || "draft",
            } as any);
            serverId = plan.id;
          }
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && (mutation.serverId || mutation.url.split("/").pop())) {
          let planId = mutation.serverId ? Number(mutation.serverId) : Number(mutation.url.split("/").pop());
          if (planId && !isNaN(planId)) {
            const current = await storage.getMicroplan(tenantId, planId);
            if (!current || current.status !== "draft") throw new Error("Only draft microplans can be edited offline.");
            const { id: _tempId, tenantId: _t, ...cleanPayload } = payload || {};
            await storage.updateMicroplan(tenantId, planId, cleanPayload);
            serverId = planId;
          }
        } else if (mutation.method === "DELETE") {
          let planId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!planId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              planId = Number(lastPart);
            }
          }
          if (planId) {
            const current = await storage.getMicroplan(tenantId, planId);
            if (current && current.status !== "draft") throw new Error("Only draft microplans can be deleted offline.");
            await storage.deleteMicroplan(tenantId, planId);
            serverId = planId;
          }
        }

      } else if (mutation.url.startsWith("/api/supervision-visits")) {
        if (mutation.method === "POST") {
          if (Array.isArray(payload.items)) {
            for (const item of payload.items) {
              await storage.createSupervisionVisit(tenantId, {
                ...item,
                tenantId,
                createdByUserId: performedById,
              });
            }
            serverId = "bulk-supervision-visits";
          } else {
            const visit = await storage.createSupervisionVisit(tenantId, {
              ...payload,
              createdByUserId: performedById,
            });
            serverId = visit.id;
          }
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          await storage.updateSupervisionVisit(tenantId, Number(mutation.serverId), payload);
          serverId = mutation.serverId;
        } else if (mutation.method === "DELETE") {
          let visitId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!visitId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              visitId = Number(lastPart);
            }
          }
          if (visitId) {
            await storage.deleteSupervisionVisit(tenantId, visitId);
            serverId = visitId;
          }
        }

      } else if (mutation.url.startsWith("/api/supervision-checklist-templates")) {
        if (mutation.method === "POST") {
          const tmpl = await storage.createChecklistTemplate(tenantId, performedById ?? null, payload);
          serverId = tmpl.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          await storage.updateChecklistTemplate(tenantId, Number(mutation.serverId), payload);
          serverId = mutation.serverId;
        } else if (mutation.method === "DELETE") {
          let tmplId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!tmplId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              tmplId = Number(lastPart);
            }
          }
          if (tmplId) {
            await storage.deleteChecklistTemplate(tenantId, tmplId);
            serverId = tmplId;
          }
        }

      } else if (mutation.url.startsWith("/api/population")) {
        if (mutation.url.includes("/import") || mutation.url.includes("/bulk")) {
          const items = Array.isArray(payload.population)
            ? payload.population
            : Array.isArray(payload.items)
              ? payload.items
              : Array.isArray(payload.records)
                ? payload.records
                : [];
          for (const item of items) {
            await storage.createPopulationData(tenantId, { ...item, tenantId });
          }
          serverId = "bulk-population";
        } else if (mutation.method === "POST") {
          const pop = await storage.createPopulationData(tenantId, payload);
          serverId = pop.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && mutation.serverId) {
          const pop = await storage.updatePopulationData(tenantId, Number(mutation.serverId), payload);
          serverId = pop?.id ?? mutation.serverId;
        } else if (mutation.method === "DELETE") {
          let popId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!popId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              popId = Number(lastPart);
            }
          }
          if (popId) {
            await storage.deletePopulationData(tenantId, popId);
            serverId = popId;
          }
        }

      } else if (mutation.url.includes("/cold-chain") || mutation.url.startsWith("/api/cold-chain")) {
        if (mutation.method === "POST") {
          let facilityId = payload.facilityId ? Number(payload.facilityId) : null;
          if (!facilityId) {
            const m = mutation.url.match(/\/api\/facilities\/(\d+)\/cold-chain/);
            if (m) facilityId = Number(m[1]);
          }
          const [inserted] = await db
            .insert(coldChainEquipment)
            .values({
              ...payload,
              facilityId: facilityId || payload.facilityId,
              tenantId,
              createdByUserId: performedById ?? null,
            } as any)
            .returning();
          serverId = inserted?.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && (mutation.serverId || mutation.url.split("/").pop())) {
          let equipId = mutation.serverId ? Number(mutation.serverId) : Number(mutation.url.split("/").pop());
          if (equipId && !isNaN(equipId)) {
            const { tenantId: _t, ...safePayload } = payload;
            await db
              .update(coldChainEquipment)
              .set({ ...safePayload, updatedAt: new Date() })
              .where(and(eq(coldChainEquipment.id, equipId), eq(coldChainEquipment.tenantId, tenantId)));
            serverId = equipId;
          }
        } else if (mutation.method === "DELETE") {
          let equipId = mutation.serverId ? Number(mutation.serverId) : Number(mutation.url.split("/").pop());
          if (equipId && !isNaN(equipId)) {
            await db
              .update(coldChainEquipment)
              .set({ isActive: false, updatedAt: new Date() })
              .where(and(eq(coldChainEquipment.id, equipId), eq(coldChainEquipment.tenantId, tenantId)));
            serverId = equipId;
          }
        }

      } else if (mutation.url.startsWith("/api/vaccines/config") || mutation.url.startsWith("/api/vaccines")) {
        if (mutation.method === "POST") {
          const { id: _tempId, tenantId: _t, ...cleanPayload } = payload || {};
          const [inserted] = await db
            .insert(vaccineConfigurations)
            .values({ ...cleanPayload, tenantId } as any)
            .returning();
          serverId = inserted?.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && (mutation.serverId || mutation.url.split("/").pop())) {
          let cfgId = mutation.serverId ? Number(mutation.serverId) : Number(mutation.url.split("/").pop());
          if (cfgId && !isNaN(cfgId)) {
            const { tenantId: _t, ...safePayload } = payload;
            await db
              .update(vaccineConfigurations)
              .set({ ...safePayload, updatedAt: new Date() })
              .where(and(eq(vaccineConfigurations.id, cfgId), eq(vaccineConfigurations.tenantId, tenantId)));
            serverId = cfgId;
          }
        }

      } else if (mutation.url.startsWith("/api/chvs") || mutation.url.startsWith("/api/community-health-volunteers")) {
        if (mutation.url.includes("/bulk-reassign") && mutation.method === "POST") {
          const chvIds = Array.isArray(payload.chvIds) ? payload.chvIds.map((x: any) => Number(x)).filter((n: number) => !isNaN(n)) : [];
          const vid = payload.villageId ? Number(payload.villageId) : null;
          let safeVid: number | null = null;
          if (vid) {
            const [foundVillage] = await db.select({ id: villages.id }).from(villages).where(and(eq(villages.id, vid), eq(villages.tenantId, tenantId))).limit(1);
            if (foundVillage) safeVid = vid;
          }
          if (chvIds.length > 0) {
            await db.update(chvProfiles)
              .set({ assignedVillageId: safeVid, updatedAt: new Date() })
              .where(and(eq(chvProfiles.tenantId, tenantId), inArray(chvProfiles.id, chvIds)));
          }
          serverId = "bulk-reassign";
        } else if (mutation.url.includes("/import") && mutation.method === "POST") {
          const items = Array.isArray(payload.items) ? payload.items : Array.isArray(payload) ? payload : [];
          for (const item of items) {
            const { id: _tId, tenantId: _t, ...cleanItem } = item;
            let itemVid: number | null = null;
            if (cleanItem.assignedVillageId) {
              const [foundV] = await db.select({ id: villages.id }).from(villages).where(and(eq(villages.id, Number(cleanItem.assignedVillageId)), eq(villages.tenantId, tenantId))).limit(1);
              if (foundV) itemVid = Number(cleanItem.assignedVillageId);
            }
            await db.insert(chvProfiles).values({
              tenantId,
              facilityId: Number(cleanItem.facilityId) || 0,
              assignedVillageId: itemVid,
              fullName: (cleanItem.fullName || cleanItem.name || "CHV").trim(),
              nrc: cleanItem.nrc || "NRC-PENDING",
              gender: cleanItem.gender || "female",
              age: cleanItem.age ? Number(cleanItem.age) : null,
              educationLevel: cleanItem.educationLevel || "primary",
              trainingReceived: cleanItem.trainingReceived || cleanItem.trainingStatus || "trained",
              roleDescription: cleanItem.roleDescription || null,
              contactPhone: cleanItem.contactPhone || null,
              yearsOfService: cleanItem.yearsOfService ? Number(cleanItem.yearsOfService) : null,
              siaRole: cleanItem.siaRole || cleanItem.campaignRole || "mobilizer",
              isActive: cleanItem.isActive ?? cleanItem.active ?? true,
              employmentStatus: cleanItem.employmentStatus || "Active - In-service",
              supervisorId: cleanItem.supervisorId ? Number(cleanItem.supervisorId) : null,
            } as any);
          }
          serverId = "bulk-import";
        } else if (mutation.method === "POST") {
          const { id: _tempId, tenantId: _t, ...cleanPayload } = payload || {};
          let resolvedVillageId: number | null = null;
          const candidateVid = (cleanPayload.assignedVillageId ?? cleanPayload.villageId) ? Number(cleanPayload.assignedVillageId ?? cleanPayload.villageId) : null;
          if (candidateVid) {
            const [foundVillage] = await db.select({ id: villages.id }).from(villages).where(and(eq(villages.id, candidateVid), eq(villages.tenantId, tenantId))).limit(1);
            if (foundVillage) resolvedVillageId = candidateVid;
          }

          let resolvedFacilityId = Number(cleanPayload.facilityId) || 0;
          const [foundFac] = await db.select({ id: facilities.id }).from(facilities).where(and(eq(facilities.id, resolvedFacilityId), eq(facilities.tenantId, tenantId))).limit(1);
          if (!foundFac) {
            const [anyFac] = await db.select({ id: facilities.id }).from(facilities).where(eq(facilities.tenantId, tenantId)).limit(1);
            if (anyFac) resolvedFacilityId = anyFac.id;
          }

          const [created] = await db.insert(chvProfiles).values({
            tenantId,
            facilityId: resolvedFacilityId,
            assignedVillageId: resolvedVillageId,
            fullName: (cleanPayload.fullName || cleanPayload.name || "CHV").trim(),
            nrc: cleanPayload.nrc || "NRC-PENDING",
            gender: cleanPayload.gender || "female",
            age: cleanPayload.age ? Number(cleanPayload.age) : null,
            educationLevel: cleanPayload.educationLevel || "primary",
            trainingReceived: cleanPayload.trainingReceived ?? cleanPayload.trainingStatus ?? "trained",
            roleDescription: cleanPayload.roleDescription || null,
            contactPhone: cleanPayload.contactPhone || null,
            yearsOfService: cleanPayload.yearsOfService ? Number(cleanPayload.yearsOfService) : null,
            siaRole: cleanPayload.siaRole ?? cleanPayload.campaignRole ?? "mobilizer",
            isActive: cleanPayload.isActive ?? cleanPayload.active ?? true,
            employmentStatus: cleanPayload.employmentStatus || "Active - In-service",
            supervisorId: cleanPayload.supervisorId ? Number(cleanPayload.supervisorId) : null,
          } as any).returning();
          serverId = created?.id;
        } else if (mutation.method === "PATCH" || mutation.method === "PUT") {
          let chvId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!chvId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              chvId = Number(lastPart);
            }
          }
          if (chvId) {
            const patchData: any = { updatedAt: new Date() };
            if (payload.fullName !== undefined || payload.name !== undefined) {
              patchData.fullName = (payload.fullName ?? payload.name ?? "").trim();
            }
            if (payload.assignedVillageId !== undefined || payload.villageId !== undefined) {
              const vid = payload.assignedVillageId ?? payload.villageId;
              const numVid = vid ? Number(vid) : null;
              if (numVid) {
                const [foundVillage] = await db.select({ id: villages.id }).from(villages).where(and(eq(villages.id, numVid), eq(villages.tenantId, tenantId))).limit(1);
                patchData.assignedVillageId = foundVillage ? numVid : null;
              } else {
                patchData.assignedVillageId = null;
              }
            }
            if (payload.facilityId !== undefined) {
              const fid = payload.facilityId ? Number(payload.facilityId) : null;
              if (fid) {
                const [foundFac] = await db.select({ id: facilities.id }).from(facilities).where(and(eq(facilities.id, fid), eq(facilities.tenantId, tenantId))).limit(1);
                if (foundFac) patchData.facilityId = fid;
              }
            }
            if (payload.nrc !== undefined) patchData.nrc = payload.nrc;
            if (payload.gender !== undefined) patchData.gender = payload.gender;
            if (payload.age !== undefined) patchData.age = payload.age ? Number(payload.age) : null;
            if (payload.educationLevel !== undefined) patchData.educationLevel = payload.educationLevel;
            if (payload.trainingReceived !== undefined || payload.trainingStatus !== undefined) {
              patchData.trainingReceived = payload.trainingReceived ?? payload.trainingStatus;
            }
            if (payload.roleDescription !== undefined) patchData.roleDescription = payload.roleDescription;
            if (payload.contactPhone !== undefined) patchData.contactPhone = payload.contactPhone;
            if (payload.yearsOfService !== undefined) patchData.yearsOfService = payload.yearsOfService ? Number(payload.yearsOfService) : null;
            if (payload.siaRole !== undefined || payload.campaignRole !== undefined) {
              patchData.siaRole = payload.siaRole ?? payload.campaignRole;
            }
            if (payload.isActive !== undefined || payload.active !== undefined) {
              patchData.isActive = payload.isActive ?? payload.active;
            }
            if (payload.employmentStatus !== undefined) patchData.employmentStatus = payload.employmentStatus;
            if (payload.supervisorId !== undefined) patchData.supervisorId = payload.supervisorId ? Number(payload.supervisorId) : null;

            await db.update(chvProfiles).set(patchData).where(and(eq(chvProfiles.id, chvId), eq(chvProfiles.tenantId, tenantId)));
            serverId = chvId;
          }
        } else if (mutation.method === "DELETE") {
          let chvId = mutation.serverId ? Number(mutation.serverId) : null;
          if (!chvId) {
            const parts = mutation.url.split("/");
            const lastPart = parts[parts.length - 1];
            if (lastPart && !isNaN(Number(lastPart))) {
              chvId = Number(lastPart);
            }
          }
          if (chvId) {
            await db.update(chvProfiles)
              .set({ isActive: false, updatedAt: new Date() })
              .where(and(eq(chvProfiles.id, chvId), eq(chvProfiles.tenantId, tenantId)));
            serverId = chvId;
          }
        }

      } else if (mutation.url.includes("/staff") || mutation.url.startsWith("/api/staff")) {
        if (mutation.method === "POST") {
          let facilityId = payload.facilityId ? Number(payload.facilityId) : null;
          if (!facilityId) {
            const m = mutation.url.match(/\/api\/facilities\/(\d+)\/staff/);
            if (m) facilityId = Number(m[1]);
          }
          const { id: _tempId, tenantId: _t, ...cleanPayload } = payload || {};
          const [inserted] = await db
            .insert(facilityStaff)
            .values({
              ...cleanPayload,
              facilityId: facilityId || cleanPayload.facilityId,
              fullName: cleanPayload.fullName || cleanPayload.name || "Staff Member",
              tenantId,
            } as any)
            .returning();
          serverId = inserted?.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && (mutation.serverId || mutation.url.split("/").pop())) {
          let staffId = mutation.serverId ? Number(mutation.serverId) : Number(mutation.url.split("/").pop());
          if (staffId && !isNaN(staffId)) {
            const { id: _tempId, tenantId: _t, ...safePayload } = payload || {};
            await db
              .update(facilityStaff)
              .set({ ...safePayload, updatedAt: new Date() })
              .where(and(eq(facilityStaff.id, staffId), eq(facilityStaff.tenantId, tenantId)));
            serverId = staffId;
          }
        } else if (mutation.method === "DELETE") {
          let staffId = mutation.serverId ? Number(mutation.serverId) : Number(mutation.url.split("/").pop());
          if (staffId && !isNaN(staffId)) {
            await db
              .delete(facilityStaff)
              .where(and(eq(facilityStaff.id, staffId), eq(facilityStaff.tenantId, tenantId)));
            serverId = staffId;
          }
        }

      } else if (mutation.url.includes("/catchments") || mutation.url.startsWith("/api/catchments")) {
        if (mutation.method === "POST") {
          let facilityId = payload.facilityId ? Number(payload.facilityId) : null;
          if (!facilityId) {
            const m = mutation.url.match(/\/api\/facilities\/(\d+)\/catchments/);
            if (m) facilityId = Number(m[1]);
          }
          const { id: _tempId, tenantId: _t, ...cleanPayload } = payload || {};
          const [inserted] = await db
            .insert(facilityCatchments)
            .values({
              ...cleanPayload,
              facilityId: facilityId || cleanPayload.facilityId,
              tenantId,
            } as any)
            .returning();
          serverId = inserted?.id;
        } else if ((mutation.method === "PATCH" || mutation.method === "PUT") && (mutation.serverId || mutation.url.split("/").pop())) {
          let catchmentId = mutation.serverId ? String(mutation.serverId) : String(mutation.url.split("/").pop());
          if (catchmentId && catchmentId !== "catchments") {
            const { id: _tempId, tenantId: _t, ...safePayload } = payload || {};
            await db
              .update(facilityCatchments)
              .set({ ...safePayload, updatedAt: new Date() })
              .where(and(eq(facilityCatchments.id, catchmentId), eq(facilityCatchments.tenantId, tenantId)));
            serverId = catchmentId;
          }
        } else if (mutation.method === "DELETE") {
          let catchmentId = mutation.serverId ? String(mutation.serverId) : String(mutation.url.split("/").pop());
          if (catchmentId && catchmentId !== "catchments") {
            await db
              .delete(facilityCatchments)
              .where(and(eq(facilityCatchments.id, catchmentId), eq(facilityCatchments.tenantId, tenantId)));
            serverId = catchmentId;
          }
        }

      } else {
        // Unknown mutation — log and skip
        console.warn(`[syncService] Unknown mutation URL: ${mutation.url}`);
        results.push({ outboxId: mutation.id, success: false, error: `Unknown mutation URL: ${mutation.url}` });
        continue;
      }

      // Audit log
      try {
        await db.insert(auditLogs).values({
          tenantId,
          userId: performedById ?? "offline-sync",
          action: `offline_sync_${mutation.method.toLowerCase()}_${mutation.entityType}`,
          entityType: mutation.entityType,
          entityId: serverId ? Number(serverId) : null,
          newValue: payload,
        } as any);
      } catch {
        // Audit failure shouldn't block the mutation result
      }

      const result: MutationResult = { outboxId: mutation.id, success: true, serverId };
      if (proximityWarnings && proximityWarnings.length > 0) {
        result.proximityWarnings = proximityWarnings;
        result.proximityNearbySessions = proximityNearby ?? [];
        // Best-effort audit so reviewers can see the offline-sync replayed
        // through a proximity warning the online path would have rejected.
        try {
          await db.insert(auditLogs).values({
            tenantId,
            userId: performedById ?? "offline-sync",
            action: "offline_sync_proximity_warning",
            entityType: "session_plan",
            entityId: serverId ? Number(serverId) : null,
            newValue: {
              warnings: proximityWarnings,
              nearbySessions: proximityNearby ?? [],
              source: "offline_outbox",
            },
          } as any);
        } catch {
          /* audit failure shouldn't block the mutation result */
        }
      }
      results.push(result);
    } catch (err: any) {
      console.error(`[syncService] mutation failed (outboxId=${mutation.id}):`, err);
      results.push({
        outboxId: mutation.id,
        success: false,
        error: err?.message ?? "Mutation failed",
      });
    }
  }

  return results;
}

// ─── Sync statistics ──────────────────────────────────────────────────────────

export async function getSyncStats(tenantId: string) {
  const [
    facilityCount,
    clientCount,
    vaccinationCount,
    sessionCount,
    reportCount,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(facilities).where(eq(facilities.tenantId, tenantId)),
    db.select({ count: sql<number>`count(*)` }).from(clients).where(eq(clients.tenantId, tenantId)),
    db.select({ count: sql<number>`count(*)` }).from(clientVaccinations).where(eq(clientVaccinations.tenantId, tenantId)),
    db.select({ count: sql<number>`count(*)` }).from(sessionPlans).where(eq(sessionPlans.tenantId, tenantId)),
    db.select({ count: sql<number>`count(*)` }).from(monthlyReports).where(eq(monthlyReports.tenantId, tenantId)),
  ]);

  return {
    facilities: Number(facilityCount[0]?.count ?? 0),
    clients: Number(clientCount[0]?.count ?? 0),
    vaccinations: Number(vaccinationCount[0]?.count ?? 0),
    sessions: Number(sessionCount[0]?.count ?? 0),
    reports: Number(reportCount[0]?.count ?? 0),
    serverTime: new Date().toISOString(),
  };
}
