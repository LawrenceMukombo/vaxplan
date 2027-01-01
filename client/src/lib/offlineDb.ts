/**
 * VaxPlan Offline Database (Dexie.js / IndexedDB)
 *
 * Local replica of the server's PostgreSQL schema.
 * Every table that should be available offline is defined here.
 *
 * Design principles:
 * - Full national replica — all data for the tenant is synced locally.
 * - `_syncedAt` timestamp on every record — used by pull-sync to detect stale rows.
 * - `outbox` table queues mutations made while offline for later replay.
 * - `conflictLog` records records that were overwritten during sync.
 */

import Dexie, { type Table } from "dexie";

// ─── Outbox (offline mutation queue) ────────────────────────────────────────

export type OutboxMethod = "POST" | "PUT" | "PATCH" | "DELETE";

export interface OutboxItem {
  id?: number;                  // auto-increment
  tenantId: string;
  entityType: string;           // "client" | "vaccination" | "stockTransaction" | ...
  method: OutboxMethod;
  url: string;                  // relative API path, e.g. "/api/clients"
  body?: string;                // JSON-serialized request body
  localId?: string;             // temporary local ID for new records
  serverId?: string | number;   // filled in after server ack
  retries: number;
  lastError?: string;
  createdAt: number;            // Date.now()
}

// ─── Conflict log ────────────────────────────────────────────────────────────

export interface ConflictLog {
  id?: number;
  tenantId: string;
  entityType: string;
  entityId: string;
  clientValue: string;          // JSON snapshot of local version
  serverValue: string;          // JSON snapshot of winning server version
  resolvedAt: number;
}

// ─── Sync metadata ───────────────────────────────────────────────────────────

export interface SyncMeta {
  key: string;                  // "lastSyncAt" | "tenantId" | "userId"
  value: string;
}

// ─── Domain entity local types (lightweight mirrors of server types) ─────────

export interface LocalFacility {
  id: number;
  tenantId: string;
  name: string;
  facilityType: string;
  hmisCode?: string;
  provinceId?: number;
  districtId?: number;
  latitude?: number;
  longitude?: number;
  _syncedAt: number;
}

/* Original LocalVillage definition commented out to preserve original structure:
export interface LocalVillage {
  id: number;
  tenantId: string;
  name: string;
  llgId?: number;
  districtId?: number;
  facilityId?: number;
  _syncedAt: number;
}
*/

// Updated LocalVillage definition including coordinates and outreach post config
export interface LocalVillage {
  id: number;
  tenantId: string;
  name: string;
  llgId?: number;
  districtId?: number;
  facilityId?: number;
  latitude?: number;
  longitude?: number;
  outreachLatitude?: number;
  outreachLongitude?: number;
  outreachPostName?: string;
  _syncedAt: number;
}


// Task #163 — Durable offline mirror of the session ↔ village link list
// served by GET /api/sessions/villages. Stored here so offline edits to
// the village set survive dialog close/reopen without depending solely on
// the React Query in-memory cache.
export interface LocalSessionVillageLink {
  sessionId: number;
  villageId: number;
  tenantId: string;
  _syncedAt: number;
  _localOnly?: boolean;
}

/*
// Original LocalClient definition:
export interface LocalClient {
  id: string;
  tenantId: string;
  facilityId: number;
  villageId: number;
  name: string;
  clientType: string;
  dateOfBirth?: string;
  gender?: string;
  parentName?: string;
  contactPhone?: string;
  catchmentStatus: string;
  isRefusal: boolean;
  clientId?: string;
  serialNumber?: number;
  registrationYear?: number;
  createdAt?: number;
  updatedAt?: number;
  _syncedAt: number;
  _localOnly?: boolean;
}
*/

// Updated LocalClient: added optional geographical resolver fields to preserve resolved names offline.
export interface LocalClient {
  id: string;
  tenantId: string;
  facilityId: number;
  villageId: number;
  name: string;
  clientType: string;
  dateOfBirth?: string;
  gender?: string;
  parentName?: string;
  contactPhone?: string;
  catchmentStatus: string;
  isRefusal: boolean;
  clientId?: string;
  serialNumber?: number;
  registrationYear?: number;
  createdAt?: number;
  updatedAt?: number;
  _syncedAt: number;
  _localOnly?: boolean;         // true if not yet confirmed by server
  _geoProvinceId?: number | null;
  _geoProvinceName?: string | null;
  _geoDistrictId?: number | null;
  _geoDistrictName?: string | null;
  _geoVillageName?: string | null;
}

export interface LocalClientVaccination {
  id: number;
  tenantId: string;
  clientId: string;
  facilityId: number;
  vaccineName?: string;
  vaccineCode?: string;
  doseNumber: number;
  administeredDate?: string;
  batchNumber?: string;
  vvmStatus?: string;
  workerName?: string;
  notes?: string;
  createdAt?: number;
  _syncedAt: number;
  _localOnly?: boolean;
}

/*
// Original Code (LocalSessionPlan used 'planName' which mismatches the Postgres 'name' column and UI 'item.name'):
export interface LocalSessionPlan {
  id: number;
  tenantId: string;
  facilityId: number;
  planName: string;
  sessionType?: string;
  scheduledDate?: string;
  status: string;
  _syncedAt: number;
}
*/

// Updated Code: Added 'name' field to align with the Postgres schema and UI, keeping 'planName' for backward compatibility.
export interface LocalSessionPlan {
  id: number;
  tenantId: string;
  facilityId: number;
  name: string;
  planName?: string;
  sessionType?: string;
  scheduledDate?: string;
  status: string;
  // Task #197 — Mirror the server column so offline-created defaulter
  // follow-up sessions surface their badge/filter before they sync.
  outreachPurpose?: string | null;
  _syncedAt: number;
  _localOnly?: boolean;
}

export interface LocalSessionDayPlan {
  id: number;
  tenantId: string;
  sessionPlanId: number;
  dayNumber: number;
  sessionDate: string;
  communitiesVisited: any;
  targetPopulation: number;
  vaccinesRequired: any;
  vitaminADoses?: number;
  dewormingDoses?: number;
  vaccineCarriers?: number;
  icePacks?: number;
  chalkSticks?: number;
  tallySheets?: number;
  distanceKm?: string;
  transportType?: string;
  fuelLiters?: string;
  actualVaccinated?: number;
  actualVialsUsed?: number;
  actualVialsWasted?: number;
  executionStatus?: string;
  executionNotes?: string;
  executedAt?: string;
  teamCount?: number;
  vaccinatorsCount?: number;
  volunteersCount?: number;
  recordersCount?: number;
  supervisorsCount?: number;
  indelibleMarkers?: number;
  coldBoxes?: number;
  _syncedAt: number;
  _localOnly?: boolean;
}

export interface LocalStockTransaction {
  id: number;
  tenantId: string;
  facilityId: number;
  vaccineConfigId?: number;
  transactionType: string;
  quantity: number;
  batchNumber?: string;
  vvmStatus?: string;
  transactionDate?: string;
  notes?: string;
  createdAt?: number;
  _syncedAt: number;
  _localOnly?: boolean;
}

export interface LocalMonthlyReport {
  id: number;
  tenantId: string;
  facilityId: number;
  month: number;
  year: number;
  approvalStatus: string;
  _syncedAt: number;
}

// Added local interfaces for offline budget planning and social mobilization support
export interface LocalBudgetItem {
  id: number;
  tenantId: string;
  facilityId: number;
  sessionId?: number | null;
  category: string;
  description: string;
  unitCost: string;
  quantity: number;
  totalCost: string;
  quarter: number;
  year: number;
  approvalStatus: string;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalMobilizationActivity {
  id: number;
  tenantId: string;
  facilityId: number;
  activityType: string;
  description?: string | null;
  targetAudience?: string | null;
  scheduledDate?: string | null;
  estimatedAttendance?: number | null;
  materialsNeeded?: any;
  budgetAllocation?: string | null;
  status: string;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalPopulationData {
  id: number;
  tenantId: string;
  regionId?: number;
  provinceId?: number;
  districtId?: number;
  year: number;
  totalPopulation?: number;
  source?: string;
  _syncedAt: number;
}

export interface LocalRegion {
  id: number;
  tenantId: string;
  name: string;
  code?: string;
  _syncedAt: number;
}

export interface LocalProvince {
  id: number;
  tenantId: string;
  name: string;
  code?: string;
  regionId?: number;
  _syncedAt: number;
}

export interface LocalDistrict {
  id: number;
  tenantId: string;
  name: string;
  code?: string;
  provinceId?: number;
  _syncedAt: number;
}

export interface LocalLlg {
  id: number;
  tenantId: string;
  name: string;
  districtId?: number;
  _syncedAt: number;
}

export interface LocalVaccineConfig {
  id: number;
  tenantId: string;
  name: string;
  code?: string;
  dosesRequired?: number;
  _syncedAt: number;
}

export interface LocalMicroplan {
  id: string | number;
  tenantId: string;
  name?: string;
  year?: number;
  status?: string;
  districtId?: number | null;
  provinceId?: number | null;
  targetPopulation?: number | null;
  totalBudget?: number | null;
  data?: any;
  approvalWorkflow?: any;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalSupervisionVisit {
  id: string | number;
  tenantId: string;
  facilityId: number;
  supervisorName?: string;
  supervisorRole?: string;
  date?: string;
  status?: string;
  score?: number | null;
  checklist?: any;
  findings?: string | null;
  actionPoints?: any;
  recommendations?: any;
  location?: any;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalSupervisionTemplate {
  id: string | number;
  tenantId?: string | null;
  name: string;
  description?: string | null;
  sections?: any;
  isActive?: boolean;
  version?: number;
  _syncedAt?: number;
}

export interface LocalColdChainEquipment {
  id: string | number;
  tenantId: string;
  facilityId: number;
  equipmentType?: string;
  model?: string;
  serialNumber?: string;
  status?: string;
  temperature?: number | null;
  lastServiceDate?: string | null;
  notes?: string | null;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalGisPolygon {
  id: string | number;
  tenantId: string;
  facilityId?: number | null;
  districtId?: number | null;
  name?: string;
  layerType?: string;
  geometry?: any;
  properties?: any;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalSettlement {
  id: string | number;
  tenantId: string;
  name: string;
  districtId?: number | null;
  provinceId?: number | null;
  facilityId?: number | null;
  population?: number | null;
  riskCategory?: string | null;
  coordinates?: any;
  latitude?: number | null;
  longitude?: number | null;
  _syncedAt?: number;
  _localOnly?: boolean;
}

export interface LocalGisCache {
  key: string;          // e.g. "grid3_settlements" | "geotiff_zmb_2020"
  tenantId: string;
  geojson?: any;        // Parsed GeoJSON (for vector layers like GRID3 settlements)
  rasterBuffer?: ArrayBuffer; // Raw GeoTIFF binary (for georaster population rasters)
  cachedAt: number;    // Date.now() — used to check for stale entries
}

// ─── Dexie Database ──────────────────────────────────────────────────────────

/* Original VaxPlanOfflineDb table and version configuration commented out:
export class VaxPlanOfflineDb extends Dexie {
  // Control tables
  outbox!: Table<OutboxItem>;
  conflictLog!: Table<ConflictLog>;
  syncMeta!: Table<SyncMeta>;

  // Admin hierarchy (rarely changes — synced once)
  regions!: Table<LocalRegion>;
  provinces!: Table<LocalProvince>;
  districts!: Table<LocalDistrict>;
  llgs!: Table<LocalLlg>;

  // Facilities & villages
  facilities!: Table<LocalFacility>;
  villages!: Table<LocalVillage>;

  // Clinical / EPI
  clients!: Table<LocalClient>;
  clientVaccinations!: Table<LocalClientVaccination>;

  // Planning
  sessionPlans!: Table<LocalSessionPlan>;
  stockTransactions!: Table<LocalStockTransaction>;
  monthlyReports!: Table<LocalMonthlyReport>;

  // Population & config
  populationData!: Table<LocalPopulationData>;
  vaccineConfigs!: Table<LocalVaccineConfig>;

  constructor() {
    super("VaxPlanOfflineDB");

    this.version(1).stores({
      // Control
      outbox:       "++id, tenantId, entityType, createdAt",
      conflictLog:  "++id, tenantId, entityType, entityId",
      syncMeta:     "key",

      // Admin hierarchy
      regions:      "id, tenantId, name",
      provinces:    "id, tenantId, regionId",
      districts:    "id, tenantId, provinceId",
      llgs:         "id, tenantId, districtId",

      // Facilities & villages
      facilities:   "id, tenantId, districtId, provinceId",
      villages:     "id, tenantId, facilityId, districtId",

      // Clinical / EPI
      clients:      "id, tenantId, facilityId, villageId, clientType",
      clientVaccinations: "id, tenantId, clientId, facilityId",

      // Planning
      sessionPlans:       "id, tenantId, facilityId, status",
      stockTransactions:  "id, tenantId, facilityId",
      monthlyReports:     "id, tenantId, facilityId, year, month",

      // Population
      populationData:  "id, tenantId, provinceId, districtId, year",
      vaccineConfigs:  "id, tenantId",
    });
  }
}
*/

// Updated VaxPlanOfflineDb including budgetItems and mobilizationActivities offline tables, plus gisCache Version 2
export class VaxPlanOfflineDb extends Dexie {
  // Control tables
  outbox!: Table<OutboxItem>;
  conflictLog!: Table<ConflictLog>;
  syncMeta!: Table<SyncMeta>;

  // Admin hierarchy (rarely changes — synced once)
  regions!: Table<LocalRegion>;
  provinces!: Table<LocalProvince>;
  districts!: Table<LocalDistrict>;
  llgs!: Table<LocalLlg>;

  // Facilities & villages
  facilities!: Table<LocalFacility>;
  villages!: Table<LocalVillage>;

  // Clinical / EPI
  clients!: Table<LocalClient>;
  clientVaccinations!: Table<LocalClientVaccination>;

  // Planning
  sessionPlans!: Table<LocalSessionPlan>;
  sessionDayPlans!: Table<LocalSessionDayPlan>;
  sessionVillageLinks!: Table<LocalSessionVillageLink>;
  budgetItems!: Table<LocalBudgetItem>;
  mobilizationActivities!: Table<LocalMobilizationActivity>;
  stockTransactions!: Table<LocalStockTransaction>;
  monthlyReports!: Table<LocalMonthlyReport>;

  // Population & config
  populationData!: Table<LocalPopulationData>;
  vaccineConfigs!: Table<LocalVaccineConfig>;

  // GIS Cache (high-performance vector and metadata caching)
  gisCache!: Table<LocalGisCache>;

  // Comprehensive offline domain tables
  microplans!: Table<LocalMicroplan>;
  supervisionVisits!: Table<LocalSupervisionVisit>;
  supervisionTemplates!: Table<LocalSupervisionTemplate>;
  coldChainEquipment!: Table<LocalColdChainEquipment>;
  gisPolygons!: Table<LocalGisPolygon>;
  settlements!: Table<LocalSettlement>;

  constructor() {
    super("VaxPlanOfflineDB");

    // Version 1 definition (retained for backward compatibility and safe migration path)
    this.version(1).stores({
      outbox:       "++id, tenantId, entityType, createdAt",
      conflictLog:  "++id, tenantId, entityType, entityId",
      syncMeta:     "key",
      regions:      "id, tenantId, name",
      provinces:    "id, tenantId, regionId",
      districts:    "id, tenantId, provinceId",
      llgs:         "id, tenantId, districtId",
      facilities:   "id, tenantId, districtId, provinceId",
      villages:     "id, tenantId, facilityId, districtId",
      clients:      "id, tenantId, facilityId, villageId, clientType",
      clientVaccinations: "id, tenantId, clientId, facilityId",
      sessionPlans:           "id, tenantId, facilityId, status",
      sessionDayPlans:        "id, tenantId, sessionPlanId",
      budgetItems:            "id, tenantId, facilityId, quarter, year",
      mobilizationActivities: "id, tenantId, facilityId",
      stockTransactions:      "id, tenantId, facilityId",
      monthlyReports:         "id, tenantId, facilityId, year, month",
      populationData:  "id, tenantId, provinceId, districtId, year",
      vaccineConfigs:  "id, tenantId",
    });

    // Version 2: Provision a dedicated high-capacity IndexedDB table specifically for caching massive GeoJSON files (e.g. GRID3 settlements)
    this.version(2).stores({
      outbox:       "++id, tenantId, entityType, createdAt",
      conflictLog:  "++id, tenantId, entityType, entityId",
      syncMeta:     "key",
      regions:      "id, tenantId, name",
      provinces:    "id, tenantId, regionId",
      districts:    "id, tenantId, provinceId",
      llgs:         "id, tenantId, districtId",
      facilities:   "id, tenantId, districtId, provinceId",
      villages:     "id, tenantId, facilityId, districtId",
      clients:      "id, tenantId, facilityId, villageId, clientType",
      clientVaccinations: "id, tenantId, clientId, facilityId",
      sessionPlans:           "id, tenantId, facilityId, status",
      sessionDayPlans:        "id, tenantId, sessionPlanId",
      budgetItems:            "id, tenantId, facilityId, quarter, year",
      mobilizationActivities: "id, tenantId, facilityId",
      stockTransactions:      "id, tenantId, facilityId",
      monthlyReports:         "id, tenantId, facilityId, year, month",
      populationData:  "id, tenantId, provinceId, districtId, year",
      vaccineConfigs:  "id, tenantId",
      gisCache:        "[key+tenantId], tenantId", // Composite primary key to avoid tenant overlap and speed up lookups
    });

    // Version 3: Extend gisCache to support binary raster (GeoTIFF ArrayBuffer) storage
    // alongside the existing GeoJSON vector cache — no structural changes to other tables.
    this.version(3).stores({
      outbox:       "++id, tenantId, entityType, createdAt",
      conflictLog:  "++id, tenantId, entityType, entityId",
      syncMeta:     "key",
      regions:      "id, tenantId, name",
      provinces:    "id, tenantId, regionId",
      districts:    "id, tenantId, provinceId",
      llgs:         "id, tenantId, districtId",
      facilities:   "id, tenantId, districtId, provinceId",
      villages:     "id, tenantId, facilityId, districtId",
      clients:      "id, tenantId, facilityId, villageId, clientType",
      clientVaccinations: "id, tenantId, clientId, facilityId",
      sessionPlans:           "id, tenantId, facilityId, status",
      sessionDayPlans:        "id, tenantId, sessionPlanId",
      budgetItems:            "id, tenantId, facilityId, quarter, year",
      mobilizationActivities: "id, tenantId, facilityId",
      stockTransactions:      "id, tenantId, facilityId",
      monthlyReports:         "id, tenantId, facilityId, year, month",
      populationData:  "id, tenantId, provinceId, districtId, year",
      vaccineConfigs:  "id, tenantId",
      // gisCache schema is unchanged — IndexedDB natively stores ArrayBuffer blobs
      // (rasterBuffer field) without any schema change, as IndexedDB is schema-flexible.
      gisCache:        "[key+tenantId], tenantId",
    });

    // Version 4 (Task #163): Add durable offline mirror of session ↔ village
    // link rows so offline edits to the village set survive dialog close/
    // reopen and a full app refresh. Composite primary key prevents
    // duplicate links per (session, village). All previous tables retained.
    this.version(4).stores({
      outbox:       "++id, tenantId, entityType, createdAt",
      conflictLog:  "++id, tenantId, entityType, entityId",
      syncMeta:     "key",
      regions:      "id, tenantId, name",
      provinces:    "id, tenantId, regionId",
      districts:    "id, tenantId, provinceId",
      llgs:         "id, tenantId, districtId",
      facilities:   "id, tenantId, districtId, provinceId",
      villages:     "id, tenantId, facilityId, districtId",
      clients:      "id, tenantId, facilityId, villageId, clientType",
      clientVaccinations: "id, tenantId, clientId, facilityId",
      sessionPlans:           "id, tenantId, facilityId, status",
      sessionDayPlans:        "id, tenantId, sessionPlanId",
      sessionVillageLinks:    "[sessionId+villageId], sessionId, tenantId",
      budgetItems:            "id, tenantId, facilityId, quarter, year",
      mobilizationActivities: "id, tenantId, facilityId",
      stockTransactions:      "id, tenantId, facilityId",
      monthlyReports:         "id, tenantId, facilityId, year, month",
      populationData:  "id, tenantId, provinceId, districtId, year",
      vaccineConfigs:  "id, tenantId",
      gisCache:        "[key+tenantId], tenantId",
    });

    // Version 5: Comprehensive offline compliance across Microplans, Supervision, Cold Chain, GIS Polygons, and Settlements
    this.version(5).stores({
      outbox:                 "++id, tenantId, entityType, createdAt",
      conflictLog:            "++id, tenantId, entityType, entityId",
      syncMeta:               "key",
      regions:                "id, tenantId, name",
      provinces:              "id, tenantId, regionId",
      districts:              "id, tenantId, provinceId",
      llgs:                   "id, tenantId, districtId",
      facilities:             "id, tenantId, districtId, provinceId",
      villages:               "id, tenantId, facilityId, districtId",
      clients:                "id, tenantId, facilityId, villageId, clientType",
      clientVaccinations:     "id, tenantId, clientId, facilityId",
      sessionPlans:           "id, tenantId, facilityId, status",
      sessionDayPlans:        "id, tenantId, sessionPlanId",
      sessionVillageLinks:    "[sessionId+villageId], sessionId, tenantId",
      budgetItems:            "id, tenantId, facilityId, quarter, year",
      mobilizationActivities: "id, tenantId, facilityId",
      stockTransactions:      "id, tenantId, facilityId",
      monthlyReports:         "id, tenantId, facilityId, year, month",
      populationData:         "id, tenantId, provinceId, districtId, year",
      vaccineConfigs:         "id, tenantId",
      gisCache:               "[key+tenantId], tenantId",
      microplans:             "id, tenantId, status, districtId, provinceId",
      supervisionVisits:      "id, tenantId, facilityId, status, date",
      supervisionTemplates:   "id, tenantId, isActive",
      coldChainEquipment:     "id, tenantId, facilityId, status",
      gisPolygons:            "id, tenantId, facilityId, districtId, layerType",
      settlements:            "id, tenantId, districtId, provinceId",
    });
  }
}

/** Singleton instance — import this everywhere */
export const offlineDb = new VaxPlanOfflineDb();

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Get the last sync timestamp for the current tenant */
const tenantMetaKey = (name: string, tenantId?: string | null) => tenantId ? `${name}:${tenantId}` : name;

export async function getLastSyncAt(tenantId?: string | null): Promise<string | null> {
  const row = await offlineDb.syncMeta.get(tenantMetaKey("lastSyncAt", tenantId));
  return row?.value ?? null;
}

/** Persist the last sync timestamp */
export async function setLastSyncAt(iso: string, tenantId?: string | null): Promise<void> {
  await offlineDb.syncMeta.put({ key: tenantMetaKey("lastSyncAt", tenantId), value: iso });
}

/** Clear all domain entity tables for local cache wiping on fingerprint mismatch */
export async function clearLocalTenantCache(tenantId?: string | null): Promise<void> {
  const tables: Table<any>[] = [
    offlineDb.regions, offlineDb.provinces, offlineDb.districts, offlineDb.llgs,
    offlineDb.facilities, offlineDb.villages, offlineDb.clients, offlineDb.clientVaccinations,
    offlineDb.sessionPlans, offlineDb.sessionDayPlans, offlineDb.sessionVillageLinks,
    offlineDb.budgetItems, offlineDb.mobilizationActivities, offlineDb.stockTransactions,
    offlineDb.monthlyReports, offlineDb.populationData, offlineDb.vaccineConfigs,
    offlineDb.microplans, offlineDb.supervisionVisits, offlineDb.supervisionTemplates,
    offlineDb.coldChainEquipment, offlineDb.gisPolygons, offlineDb.settlements,
  ];
  if (!tenantId) {
    await Promise.all([...tables.map((table) => table.clear()), offlineDb.gisCache.clear()]);
    return;
  }
  await Promise.all(tables.map((table) => table.where("tenantId").equals(tenantId).delete()));
}

/** Get the database fingerprint */
export async function getDbFingerprint(tenantId?: string | null): Promise<string | null> {
  const row = await offlineDb.syncMeta.get(tenantMetaKey("dbFingerprint", tenantId));
  return row?.value ?? null;
}

/** Persist the database fingerprint */
export async function setDbFingerprint(fingerprint: string, tenantId?: string | null): Promise<void> {
  await offlineDb.syncMeta.put({ key: tenantMetaKey("dbFingerprint", tenantId), value: fingerprint });
}

// ─── Outbox flush lease (prevents SW + page from double-flushing) ────────────

const OUTBOX_LEASE_KEY = "outbox-flush-lease";
const OUTBOX_LEASE_TTL_MS = 30_000;

/** Try to acquire an exclusive lease to flush the outbox. Returns the
 *  ownerId we hold (pass it back to releaseOutboxLease) or null if
 *  another context already holds an unexpired lease. */
function parseLease(raw: string | undefined | null): { ownerId: string; expiresAt: number } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.ownerId === "string" && typeof parsed.expiresAt === "number") {
      return parsed;
    }
  } catch {
    /* not JSON — treat as no lease */
  }
  return null;
}

export async function acquireOutboxLease(owner: string): Promise<string | null> {
  const now = Date.now();
  return await offlineDb.transaction("rw", offlineDb.syncMeta, async () => {
    const existing = await offlineDb.syncMeta.get(OUTBOX_LEASE_KEY);
    const lease = parseLease(existing?.value);
    if (lease && lease.expiresAt > now) return null;
    const next = JSON.stringify({ ownerId: owner, expiresAt: now + OUTBOX_LEASE_TTL_MS });
    await offlineDb.syncMeta.put({ key: OUTBOX_LEASE_KEY, value: next });
    return owner;
  });
}

/** Release a lease only if we still hold it (no-op otherwise). */
export async function releaseOutboxLease(owner: string): Promise<void> {
  await offlineDb.transaction("rw", offlineDb.syncMeta, async () => {
    const existing = await offlineDb.syncMeta.get(OUTBOX_LEASE_KEY);
    const lease = parseLease(existing?.value);
    if (lease && lease.ownerId === owner) {
      await offlineDb.syncMeta.delete(OUTBOX_LEASE_KEY);
    }
  });
}

/** Queue a mutation to replay when online */
export async function enqueueOutbox(item: Omit<OutboxItem, "id" | "retries" | "createdAt">): Promise<number> {
  // Runtime guard — the server batch replay does JSON.parse(body) and
  // groups by tenantId, so a missing tenantId or a non-string body
  // would silently break sync. Fail loudly here instead.
  if (!item || typeof item.tenantId !== "string" || !item.tenantId) {
    throw new Error("enqueueOutbox: tenantId is required");
  }
  if (item.body !== undefined && typeof item.body !== "string") {
    throw new Error("enqueueOutbox: body must be a JSON string (use JSON.stringify)");
  }
  const id = await offlineDb.outbox.add({
    ...item,
    retries: 0,
    createdAt: Date.now(),
  });
  // Ask the Service Worker to flush as soon as connectivity returns,
  // even if the tab is closed. Falls back to the in-page periodic
  // flush in syncEngine on browsers without Background Sync — and we
  // surface a one-time hint on browsers that lack the API.
  try {
    const [{ registerBackgroundOutboxFlush, maybeShowUnsupportedHint }, { toast }] =
      await Promise.all([
        import("./backgroundSync"),
        import("../hooks/use-toast"),
      ]);
    const registered = await registerBackgroundOutboxFlush();
    if (!registered) maybeShowUnsupportedHint(toast);
  } catch {
    /* ignore — best effort */
  }
  return id;
}

/** Count pending outbox items that are still eligible to sync (retries < 5) */
export async function countPendingMutations(tenantId: string): Promise<number> {
  const all = await offlineDb.outbox.where("tenantId").equals(tenantId).toArray();
  return all.filter((i) => i.retries < 5).length;
}

/** Bulk-write a synced entity collection (replaces stale rows) */
export async function bulkSyncEntities<T extends { id: any; tenantId: string }>(
  table: Table<T>,
  rows: T[],
  replaceTenantId?: string,
): Promise<void> {
  await offlineDb.transaction("rw", table, async () => {
    if (replaceTenantId) {
      const currentRows = await table.where("tenantId").equals(replaceTenantId).toArray();
      const incomingKeys = new Set(rows.map((row) => String(row.id)));
      const staleKeys = currentRows
        .filter((row: any) => !row?._localOnly && !incomingKeys.has(String(row.id)))
        .map((row) => row.id);
      if (staleKeys.length) await table.bulkDelete(staleKeys as any[]);
    }
    if (rows.length) await table.bulkPut(rows);
  });
}

/** Retrieve cached GIS vector (GeoJSON) or raster data from Dexie IndexedDB */
export async function getCachedGisData(key: string, tenantId: string = "global"): Promise<any | null> {
  try {
    const record = await offlineDb.gisCache.get([key, tenantId]);
    return record?.geojson || record?.rasterBuffer || null;
  } catch (e) {
    console.warn(`[GIS Cache] Error reading cache for ${key}:`, e);
    return null;
  }
}

/** Store GIS vector (GeoJSON) or raster data in Dexie IndexedDB with timestamp */
export async function setCachedGisData(
  key: string,
  tenantId: string = "global",
  data: { geojson?: any; rasterBuffer?: ArrayBuffer }
): Promise<void> {
  try {
    await offlineDb.gisCache.put({
      key,
      tenantId,
      ...data,
      cachedAt: Date.now(),
    });
  } catch (e) {
    console.warn(`[GIS Cache] Error persisting cache for ${key}:`, e);
  }
}
