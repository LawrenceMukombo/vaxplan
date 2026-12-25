/**
 * HIS Interoperability Service
 *
 * Provides standards-based adapters for pushing VaxPlan data to external
 * Health Information Systems (HIS):
 *
 *   - DHIS2          (WHO/UNICEF recommended national HIS for Africa/Asia)
 *   - HL7 FHIR R4    (Immunization + Patient resources)
 *   - HMIS Generic   (configurable REST adapter for country-specific systems)
 *
 * SECURITY: Credentials are NEVER stored in the database. Each integration
 * config in `tenants.settings.hisIntegrations` holds only a `secretRef` — the
 * name of an environment variable (or future secret-manager path) that holds
 * the actual token/password.
 *
 * Env variable naming convention:
 *   HIS_{ADAPTER}_{TENANT_CODE}_TOKEN   e.g. HIS_DHIS2_SSD_TOKEN
 *   HIS_{ADAPTER}_{TENANT_CODE}_URL     e.g. HIS_DHIS2_SSD_URL
 *
 * This service is intentionally adapter-pattern: adding a new HIS standard
 * means adding a new class that implements HisAdapter.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single HIS integration config, stored in tenants.settings.hisIntegrations[] */
export interface HisIntegrationConfig {
  /** Unique ID within the tenant, e.g. "dhis2-primary" */
  id: string;
  /** Adapter type — determines which HisAdapter is used */
  type: "dhis2" | "fhir_r4" | "hmis_generic";
  /** Human-readable label for UI display */
  label: string;
  /** Base URL of the external HIS, e.g. "https://dhis2.moh.gov.ss" */
  baseUrl: string;
  /**
   * Reference to the environment variable holding the bearer token / API key.
   * The actual secret is NEVER stored here — only the env var NAME.
   * Example: "HIS_DHIS2_SSD_TOKEN"
   */
  secretRef: string;
  /** Whether this integration is active */
  enabled: boolean;
  /**
   * Optional: DHIS2 organisation unit UID that represents the national level.
   * Used as the default org unit when posting aggregate data.
   */
  dhis2RootOrgUnit?: string;
  /**
   * Optional: DHIS2 data set UID for immunization data.
   */
  dhis2DataSetUid?: string;
  /** Facility organisation-unit level in the country DHIS2 hierarchy. */
  dhis2FacilityOrgUnitLevel?: number;
  /** Authentication scheme used by the country DHIS2 instance. */
  authScheme?: "bearer" | "apiToken" | "basic";
  /** Explicit opt-in for demonstrations. Never inferred from a missing secret. */
  simulationMode?: boolean;
  /**
   * Optional: FHIR base URL if different from baseUrl (e.g. OpenMRS exposes
   * FHIR at a separate path).
   */
  fhirBaseUrl?: string;
}

/** Runtime status of a push/pull operation */
export interface HisOperationResult {
  integrationId: string;
  integrationLabel: string;
  success: boolean;
  recordsProcessed: number;
  errors: string[];
  warnings: string[];
  durationMs: number;
  timestamp: string;
}

/** Immunization row passed to adapters for push operations */
export interface ImmunizationRecord {
  clientId?: string;
  clientExternalHisId?: string;
  facilityId: number;
  facilityDhis2OrgUnitId?: string;
  facilityHmisCode?: string;
  vaccineName: string;
  vaccineCode?: string;        // CVX / ICD-11 code
  doseNumber: number;
  administeredDate: string;    // ISO 8601 date
  batchNumber?: string;
  vvmStatus?: string;
  workerName?: string;
  tenantCode: string;
}

/** Client/Patient record for FHIR Patient resource creation */
export interface PatientRecord {
  externalHisId?: string;
  firstName: string;
  lastName?: string;
  dateOfBirth?: string;        // ISO 8601 date
  gender?: "male" | "female" | "unknown";
  facilityHmisCode?: string;
  villageId?: number;
  tenantCode: string;
}

/**
 * Inputs needed to build a fully-linked FHIR vaccination bundle
 * (Patient + Encounter + Immunization + Location + Practitioner)
 * for WHO SMART Guidelines IMMZ / SMART Vaccination Certificate compatibility.
 */
export interface VaccinationBundleInput {
  tenantCode: string;
  client: {
    id: string;
    name: string;
    dateOfBirth?: string | Date | null;
    gender?: string | null;
    externalHisId?: string | null;
  };
  vaccination: {
    id: number;
    vaccineName: string;
    vaccineCode?: string | null;   // CVX code if known
    doseNumber?: number | null;
    administeredDate: string | Date;
    batchNumber?: string | null;
    expiryDate?: string | Date | null;
    vvmStatus?: number | string | null;
  };
  facility: {
    id: number;
    name: string;
    hmisCode?: string | null;
    latitude?: string | number | null;
    longitude?: string | number | null;
    address?: string | null;
  };
  practitioner?: {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
  } | null;
}

/** Org unit pulled from DHIS2 for facility enrichment */
export interface OrgUnitRecord {
  dhis2Id: string;
  dhis2Code?: string;
  name: string;
  level: number;
  parentId?: string;
  coordinates?: [number, number];
}

// ---------------------------------------------------------------------------
// Base Adapter Interface
// ---------------------------------------------------------------------------

interface HisAdapter {
  readonly type: string;
  readonly config: HisIntegrationConfig;

  /** Resolve the bearer token from environment */
  getToken(): string;

  /** Push a batch of immunization records */
  pushImmunizations(records: ImmunizationRecord[]): Promise<HisOperationResult>;

  /** Push a single client record as a patient */
  pushPatient(record: PatientRecord): Promise<HisOperationResult>;

  /** Pull org units from the external HIS (for facility enrichment) */
  pullOrgUnits(): Promise<{ result: HisOperationResult; orgUnits: OrgUnitRecord[] }>;
}

// ---------------------------------------------------------------------------
// Helper: secure token resolution
// ---------------------------------------------------------------------------

/*
// Original resolveToken (commented out to preserve the rigid behavior for production enforcement):
function resolveToken(secretRef: string): string {
  const value = process.env[secretRef];
  if (!value) {
    throw new Error(
      `HIS integration token not found. Set environment variable "${secretRef}" ` +
      `with the bearer token / API key for this integration.`,
    );
  }
  return value;
}
*/

// Updated resolveToken with environment-resilient demo simulation support:
function resolveToken(secretRef: string, simulationMode = false): string {
  const value = process.env[secretRef];
  if (!value) {
    if (simulationMode) return "mock_his_integration_token_for_demo_purposes";
    throw new Error(
      `HIS integration credential not found. Set environment variable "${secretRef}" or explicitly enable simulation mode.`,
    );
  }
  return value;
}

// Exported helper for sibling services (Task #40 inbound coverage pull)
export function resolveTokenForRef(secretRef: string, simulationMode = false): string {
  return resolveToken(secretRef, simulationMode);
}

/**
 * Validate outbound HIS URL to prevent SSRF (Server-Side Request Forgery).
 * Enforces:
 * - Valid HTTP/HTTPS protocol
 * - Blocks AWS/GCP/Azure link-local metadata endpoints (169.254.169.254, 169.254.0.0/16, metadata.google.internal)
 * - In production mode, blocks loopback and private RFC1918 addresses unless explicitly in dev/test
 */
export function validateOutboundUrl(urlStr: string): void {
  if (!urlStr || typeof urlStr !== "string") {
    throw new Error("Invalid URL: URL string is empty or undefined");
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid URL format: "${urlStr}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid protocol "${parsed.protocol}": Only HTTP and HTTPS are allowed`);
  }

  const hostname = parsed.hostname.toLowerCase();

  // Cloud metadata protection (always blocked across all environments)
  const isCloudMetadata =
    hostname === "169.254.169.254" ||
    hostname.startsWith("169.254.") ||
    hostname === "metadata.google.internal" ||
    hostname.endsWith(".metadata.google.internal") ||
    hostname === "instance-data";

  if (isCloudMetadata) {
    throw new Error(`Access to cloud metadata service (${hostname}) is blocked for security`);
  }

  // In production, block loopback and local private networks
  if (process.env.NODE_ENV === "production") {
    const isLoopback =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "0.0.0.0" ||
      hostname === "::1" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".internal") ||
      hostname.endsWith(".local");

    const isPrivateIp =
      /^10\./.test(hostname) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname) ||
      /^192\.168\./.test(hostname);

    if (isLoopback || isPrivateIp) {
      throw new Error(`Access to local/private network endpoint (${hostname}) is blocked in production`);
    }
  }
}

export function normalizeDhis2BaseUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "").replace(/\/api$/i, "");
  validateOutboundUrl(normalized);
  return normalized;
}

export function buildDhis2Headers(
  token: string,
  authScheme: HisIntegrationConfig["authScheme"] = "bearer",
): Record<string, string> {
  const hasScheme = /^(Bearer|Basic|ApiToken)\s/i.test(token);
  const scheme = authScheme === "apiToken" ? "ApiToken" : authScheme === "basic" ? "Basic" : "Bearer";
  return {
    "Authorization": hasScheme ? token : `${scheme} ${token}`,
    "Content-Type": "application/json",
    "Accept": "application/json",
  };
}

export function buildHeaders(token: string): Record<string, string> {
  return buildDhis2Headers(token, "bearer");
}

// ---------------------------------------------------------------------------
// DHIS2 Adapter
// ---------------------------------------------------------------------------

/**
 * DHIS2 Web API v2 adapter.
 *
 * Aggregate data is posted to /api/dataValueSets.
 * Org units are pulled from /api/organisationUnits.
 *
 * DHIS2 data model:
 *   dataValueSets → dataValues[]
 *     dataElement: <DHIS2 DE UID>
 *     orgUnit:     <DHIS2 OU UID>
 *     period:      <DHIS2 period, e.g. "202405" for May 2024>
 *     value:       <string>
 *
 * CVX → DHIS2 dataElement mapping is maintained in env-driven config
 * or defaults from WHO PAHO recommendations.
 */
export class Dhis2Adapter implements HisAdapter {
  readonly type = "dhis2";
  readonly config: HisIntegrationConfig;

  constructor(config: HisIntegrationConfig) {
    this.config = config;
  }

  getToken(): string {
    return resolveToken(this.config.secretRef, this.config.simulationMode);
  }

  async pushImmunizations(records: ImmunizationRecord[]): Promise<HisOperationResult> {
    const startMs = Date.now();
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      const token = this.getToken();
      if (token === "mock_his_integration_token_for_demo_purposes") {
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: records.length,
          errors: [],
          warnings: ["SIMULATION MODE: DHIS2 server mocked successfully."],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        };
      }

      // Group by facility + month → aggregate data values
      const dataValues: Array<{
        dataElement: string;
        period: string;
        orgUnit: string;
        value: string;
      }> = [];

      // Group records by (orgUnit, period, vaccine)
      const groups = new Map<string, number>();
      for (const rec of records) {
        const period = rec.administeredDate.slice(0, 7).replace("-", ""); // "202405"
        if (!rec.facilityDhis2OrgUnitId) {
          warnings.push(`Record for "${rec.vaccineName}" at facility ${rec.facilityId} has no DHIS2 org unit and was skipped.`);
          continue;
        }
        const key = `${rec.facilityDhis2OrgUnitId}|${period}|${rec.vaccineName}`;
        groups.set(key, (groups.get(key) ?? 0) + 1);
      }

      for (const [key, count] of Array.from(groups.entries())) {
        const [orgUnit, period, vaccineName] = key.split("|");
        // Map vaccine name → DHIS2 data element UID from environment
        const envKey = `DHIS2_DE_${vaccineName.replace(/[^A-Z0-9]/gi, "_").toUpperCase()}_UID`;
        const dataElement = process.env[envKey];
        if (!dataElement) {
          warnings.push(`No DHIS2 data element UID for vaccine "${vaccineName}". Set env var "${envKey}".`);
          continue;
        }
        dataValues.push({ dataElement, period, orgUnit, value: String(count) });
      }

      if (dataValues.length === 0) {
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: 0,
          errors,
          warnings: [...warnings, "No data values to push (check DHIS2 data element UID mappings)"],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        };
      }

      const payload = {
        dataSet: this.config.dhis2DataSetUid ?? undefined,
        dataValues,
      };

      const url = `${normalizeDhis2BaseUrl(this.config.baseUrl)}/api/dataValueSets`;
      const response = await fetch(url, {
        method: "POST",
        headers: buildDhis2Headers(token, this.config.authScheme),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`DHIS2 dataValueSets POST ${response.status}: ${body}`);
      }

      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: true,
        recordsProcessed: records.length,
        errors,
        warnings,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: [...errors, err.message ?? String(err)],
        warnings,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async pushPatient(record: PatientRecord): Promise<HisOperationResult> {
    const startMs = Date.now();
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      const token = this.getToken();
      const orgUnit = record.facilityHmisCode || (record as any).facilityDhis2OrgUnitId;
      if (!orgUnit) {
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: false,
          recordsProcessed: 0,
          errors: [`Patient "${record.externalHisId || record.firstName}" has no mapped DHIS2 orgUnit (facilityHmisCode).`],
          warnings,
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        };
      }

      const trackedEntityType = process.env.DHIS2_TRACKED_ENTITY_TYPE_UID || "nEenWmSyUEp";
      const programUid = process.env.DHIS2_TRACKER_PROGRAM_UID || undefined;
      const attrMap = {
        firstName: process.env.DHIS2_TEA_NAME_UID || "w75KJ2mc4zz",
        lastName: process.env.DHIS2_TEA_LASTNAME_UID || "zDhUuAYrxNC",
        dob: process.env.DHIS2_TEA_DOB_UID || "iESIqZ0R0R0",
        gender: process.env.DHIS2_TEA_GENDER_UID || "oindugucx72",
      };

      const attributes: Array<{ attribute: string; value: string }> = [
        { attribute: attrMap.firstName, value: record.firstName },
      ];
      if (record.lastName) attributes.push({ attribute: attrMap.lastName, value: record.lastName });
      if (record.dateOfBirth) attributes.push({ attribute: attrMap.dob, value: String(record.dateOfBirth).slice(0, 10) });
      if (record.gender) attributes.push({ attribute: attrMap.gender, value: record.gender });

      const trackerPayload: any = {
        trackedEntities: [
          {
            trackedEntityType,
            orgUnit,
            attributes,
            ...(programUid
              ? {
                  enrollments: [
                    {
                      program: programUid,
                      orgUnit,
                      enrolledAt: new Date().toISOString().slice(0, 10),
                      status: "ACTIVE",
                    },
                  ],
                }
              : {}),
          },
        ],
      };

      if (token === "mock_his_integration_token_for_demo_purposes") {
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: 1,
          errors: [],
          warnings: ["SIMULATION MODE: Patient pushed to DHIS2 Tracker payload (not transmitted)."],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        };
      }

      const url = `${normalizeDhis2BaseUrl(this.config.baseUrl)}/api/tracker?async=false`;
      const response = await fetch(url, {
        method: "POST",
        headers: buildDhis2Headers(token, this.config.authScheme),
        body: JSON.stringify(trackerPayload),
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`DHIS2 Tracker POST ${response.status}: ${body}`);
      }

      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: true,
        recordsProcessed: 1,
        errors,
        warnings,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: [...errors, err.message ?? String(err)],
        warnings,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async pullOrgUnits(): Promise<{ result: HisOperationResult; orgUnits: OrgUnitRecord[] }> {
    const startMs = Date.now();
    const errors: string[] = [];
    const orgUnits: OrgUnitRecord[] = [];

    try {
      const token = this.getToken();
      if (token === "mock_his_integration_token_for_demo_purposes") {
        return {
          result: {
            integrationId: this.config.id,
            integrationLabel: this.config.label,
            success: true,
            recordsProcessed: 3,
            errors: [],
            warnings: ["SIMULATION MODE: Org units pulled from mock catalog."],
            durationMs: Date.now() - startMs,
            timestamp: new Date().toISOString(),
          },
          orgUnits: [
            { dhis2Id: "ou-mock-1", name: "Mock Central Hospital", level: 4, parentId: "district-1" },
            { dhis2Id: "ou-mock-2", name: "Mock Clinic A", level: 4, parentId: "district-1" },
            { dhis2Id: "ou-mock-3", name: "Mock Outreach Point B", level: 4, parentId: "district-2" },
          ],
        };
      }
      // Fetch facility org units within the configured country/root hierarchy.
      // Fields: id, code, name, level, parent, geometry
      const params = new URLSearchParams({
        paging: "false",
        level: String(this.config.dhis2FacilityOrgUnitLevel ?? 4),
        fields: "id,code,name,level,parent[id],geometry",
      });
      if (this.config.dhis2RootOrgUnit) {
        params.set("filter", `path:like:/${this.config.dhis2RootOrgUnit}`);
      }
      const url = `${normalizeDhis2BaseUrl(this.config.baseUrl)}/api/organisationUnits?${params}`;
      const response = await fetch(url, {
        headers: buildDhis2Headers(token, this.config.authScheme),
        signal: AbortSignal.timeout(60_000),
      });

      if (!response.ok) {
        throw new Error(`DHIS2 orgUnits GET ${response.status}: ${await response.text()}`);
      }

      const data = await response.json() as { organisationUnits: any[] };
      for (const ou of data.organisationUnits ?? []) {
        const coordinates: [number, number] | undefined =
          ou.geometry?.type === "Point"
            ? [ou.geometry.coordinates[0], ou.geometry.coordinates[1]]
            : undefined;

        orgUnits.push({
          dhis2Id: ou.id,
          dhis2Code: ou.code,
          name: ou.name,
          level: ou.level,
          parentId: ou.parent?.id,
          coordinates,
        });
      }

      return {
        result: {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: orgUnits.length,
          errors,
          warnings: [],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        },
        orgUnits,
      };
    } catch (err: any) {
      return {
        result: {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: false,
          recordsProcessed: 0,
          errors: [...errors, err.message ?? String(err)],
          warnings: [],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        },
        orgUnits: [],
      };
    }
  }
}

// ---------------------------------------------------------------------------
// HL7 FHIR R4 Adapter
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// FHIR R4 Resource Builders (Patient, Encounter, Immunization, Location, Practitioner)
// ---------------------------------------------------------------------------

/**
 * Tenant-namespaced FHIR identifier system URLs. Using a stable per-tenant
 * system + the VaxPlan primary key as the identifier value guarantees the
 * destination server can upsert (conditional update) instead of duplicating
 * resources on every push.
 */
function fhirIdSystem(tenantCode: string, kind: string): string {
  return `http://vaxplan.io/fhir/sid/${tenantCode.toLowerCase()}/${kind}`;
}

function toIsoDate(d: string | Date | null | undefined): string | undefined {
  if (!d) return undefined;
  const dt = typeof d === "string" ? new Date(d) : d;
  if (isNaN(dt.getTime())) return undefined;
  return dt.toISOString();
}

function toIsoDay(d: string | Date | null | undefined): string | undefined {
  const iso = toIsoDate(d);
  return iso ? iso.slice(0, 10) : undefined;
}

function normalizeGender(g: string | null | undefined): "male" | "female" | "other" | "unknown" {
  const v = (g ?? "").toLowerCase();
  if (v === "male" || v === "female" || v === "other") return v;
  return "unknown";
}

/**
 * Minimal CVX (vaccine code) mapping for the antigens VaxPlan ships seeded.
 * Fuller SNOMED/CVX coverage is a separate task; this gives us valid coding
 * for the common WHO EPI antigens so SMART VC clients can parse them.
 */
const VAXPLAN_CVX_MAP: Record<string, { code: string; display: string }> = {
  BCG:                { code: "19",  display: "BCG" },
  "HEPB":             { code: "08",  display: "Hep B" },
  "HEPB-BIRTH":       { code: "08",  display: "Hep B, adolescent or pediatric" },
  OPV:                { code: "89",  display: "Polio, NOS (OPV)" },
  IPV:                { code: "10",  display: "IPV" },
  PENTA:              { code: "120", display: "DTaP-Hib-IPV" },
  "PENTA-1":          { code: "120", display: "DTaP-Hib-IPV" },
  "PENTA-2":          { code: "120", display: "DTaP-Hib-IPV" },
  "PENTA-3":          { code: "120", display: "DTaP-Hib-IPV" },
  PCV:                { code: "133", display: "Pneumococcal conjugate PCV 13" },
  ROTA:               { code: "116", display: "Rotavirus, pentavalent" },
  MEASLES:            { code: "05",  display: "Measles" },
  MR:                 { code: "04",  display: "M/R" },
  MMR:                { code: "03",  display: "MMR" },
  TT:                 { code: "113", display: "Td (adult)" },
  TD:                 { code: "113", display: "Td (adult)" },
};

function vaccineCoding(name: string, explicit?: string | null): { system: string; code: string; display: string }[] {
  if (explicit) {
    return [{ system: "http://hl7.org/fhir/sid/cvx", code: explicit, display: name }];
  }
  const key = name.toUpperCase().replace(/\s+/g, "");
  const mapped = VAXPLAN_CVX_MAP[key] ?? VAXPLAN_CVX_MAP[key.split("-")[0]];
  if (mapped) {
    return [{ system: "http://hl7.org/fhir/sid/cvx", code: mapped.code, display: mapped.display }];
  }
  return [{ system: "http://vaxplan.io/fhir/CodeSystem/vaccine-name", code: key || "UNKNOWN", display: name }];
}

export function buildPatient(input: VaccinationBundleInput): any {
  const c = input.client;
  const identifiers: any[] = [
    { system: fhirIdSystem(input.tenantCode, "client"), value: c.id },
  ];
  if (c.externalHisId) {
    identifiers.push({ system: "http://vaxplan.io/fhir/sid/external-his", value: c.externalHisId });
  }
  const parts = c.name.trim().split(/\s+/);
  const family = parts.length > 1 ? parts[parts.length - 1] : undefined;
  const given = parts.length > 1 ? parts.slice(0, -1) : [c.name];
  return {
    resourceType: "Patient",
    identifier: identifiers,
    name: [family ? { family, given } : { given: [c.name], text: c.name }],
    gender: normalizeGender(c.gender),
    birthDate: toIsoDay(c.dateOfBirth ?? undefined),
  };
}

export function buildLocation(input: VaccinationBundleInput): any {
  const f = input.facility;
  const lat = f.latitude != null ? Number(f.latitude) : undefined;
  const lon = f.longitude != null ? Number(f.longitude) : undefined;
  const identifiers: any[] = [
    { system: fhirIdSystem(input.tenantCode, "facility"), value: String(f.id) },
  ];
  if (f.hmisCode) {
    identifiers.push({ system: "http://vaxplan.io/fhir/sid/hmis", value: f.hmisCode });
  }
  return {
    resourceType: "Location",
    identifier: identifiers,
    status: "active",
    name: f.name,
    address: f.address ? { text: f.address } : undefined,
    position:
      Number.isFinite(lat) && Number.isFinite(lon)
        ? { latitude: lat, longitude: lon }
        : undefined,
    physicalType: {
      coding: [
        {
          system: "http://terminology.hl7.org/CodeSystem/location-physical-type",
          code: "si",
          display: "Site",
        },
      ],
    },
  };
}

export function buildPractitioner(input: VaccinationBundleInput): any | null {
  const p = input.practitioner;
  if (!p) return null;
  const parts = [p.firstName, p.lastName].filter(Boolean) as string[];
  const display = parts.length ? parts.join(" ") : (p.email ?? p.id);
  return {
    resourceType: "Practitioner",
    identifier: [{ system: fhirIdSystem(input.tenantCode, "practitioner"), value: p.id }],
    active: true,
    name: [
      {
        text: display,
        family: p.lastName ?? undefined,
        given: p.firstName ? [p.firstName] : undefined,
      },
    ],
    telecom: p.email ? [{ system: "email", value: p.email }] : undefined,
  };
}

export function buildEncounter(
  input: VaccinationBundleInput,
  refs: { patientUrn: string; locationUrn: string; practitionerUrn?: string },
): any {
  const occurredAt = toIsoDate(input.vaccination.administeredDate) ?? new Date().toISOString();
  return {
    resourceType: "Encounter",
    identifier: [
      { system: fhirIdSystem(input.tenantCode, "encounter"), value: `vacc-${input.vaccination.id}` },
    ],
    status: "finished",
    class: {
      system: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
      code: "AMB",
      display: "ambulatory",
    },
    type: [
      {
        coding: [
          { system: "http://snomed.info/sct", code: "33879002", display: "Active immunization" },
        ],
      },
    ],
    subject: { reference: refs.patientUrn },
    period: { start: occurredAt, end: occurredAt },
    location: [{ location: { reference: refs.locationUrn } }],
    participant: refs.practitionerUrn
      ? [{ individual: { reference: refs.practitionerUrn } }]
      : undefined,
  };
}

export function buildImmunization(
  input: VaccinationBundleInput,
  refs: { patientUrn: string; locationUrn: string; encounterUrn: string; practitionerUrn?: string },
): any {
  const v = input.vaccination;
  const occurredAt = toIsoDate(v.administeredDate) ?? new Date().toISOString();
  const extensions: any[] = [];
  if (v.vvmStatus != null) {
    extensions.push({
      url: "http://vaxplan.io/fhir/StructureDefinition/vvm-status",
      valueString: String(v.vvmStatus),
    });
  }
  return {
    resourceType: "Immunization",
    identifier: [
      { system: fhirIdSystem(input.tenantCode, "immunization"), value: String(v.id) },
    ],
    status: "completed",
    vaccineCode: { coding: vaccineCoding(v.vaccineName, v.vaccineCode) },
    patient: { reference: refs.patientUrn },
    encounter: { reference: refs.encounterUrn },
    occurrenceDateTime: occurredAt,
    primarySource: true,
    location: { reference: refs.locationUrn },
    lotNumber: v.batchNumber ?? undefined,
    expirationDate: toIsoDay(v.expiryDate ?? undefined),
    performer: refs.practitionerUrn
      ? [
          {
            function: {
              coding: [
                {
                  system: "http://terminology.hl7.org/CodeSystem/v2-0443",
                  code: "AP",
                  display: "Administering Provider",
                },
              ],
            },
            actor: { reference: refs.practitionerUrn },
          },
        ]
      : undefined,
    protocolApplied: v.doseNumber != null
      ? [{ doseNumberPositiveInt: v.doseNumber }]
      : undefined,
    extension: extensions.length ? extensions : undefined,
  };
}

/**
 * Build an HL7 FHIR R4 AdverseEvent resource for WHO AEFI pharmacovigilance.
 */
export function buildFhirAdverseEvent(input: {
  id: string;
  clientId?: string | null;
  vaccinationId?: string | null;
  vaccineName: string;
  batchNumber?: string | null;
  onsetDate: string;
  reportedDate: string;
  isSerious: boolean;
  reactionCode?: string | null;
  reactionDescription: string;
  outcome?: string | null;
  causalityClassification?: string | null;
}): any {
  return {
    resourceType: "AdverseEvent",
    id: input.id,
    identifier: {
      system: "https://vaxplan.org/fhir/aefi",
      value: input.id,
    },
    actuality: "actual",
    category: [
      {
        coding: [
          {
            system: "http://terminology.hl7.org/CodeSystem/adverse-event-category",
            code: "product-use-error",
            display: "AEFI — Adverse Event Following Immunization",
          },
        ],
      },
    ],
    event: {
      ...(input.reactionCode
        ? {
            coding: [
              {
                system: "http://id.who.int/icd/release/11/mms",
                code: input.reactionCode,
                display: input.reactionDescription,
              },
            ],
          }
        : {}),
      text: input.reactionDescription,
    },
    subject: input.clientId
      ? { reference: `Patient/${input.clientId}` }
      : { display: "Anonymous Immunization Client" },
    date: input.onsetDate,
    recordedDate: input.reportedDate,
    seriousness: {
      coding: [
        {
          system: "http://terminology.hl7.org/CodeSystem/adverse-event-seriousness",
          code: input.isSerious ? "Serious" : "Non-serious",
          display: input.isSerious ? "Serious" : "Non-serious",
        },
      ],
    },
    outcome: input.outcome
      ? {
          coding: [
            {
              system: "http://terminology.hl7.org/CodeSystem/adverse-event-outcome",
              code: input.outcome,
            },
          ],
        }
      : undefined,
    suspectEntity: [
      {
        instance: input.vaccinationId
          ? { reference: `Immunization/${input.vaccinationId}`, display: input.vaccineName }
          : { display: `${input.vaccineName}${input.batchNumber ? ` (Lot ${input.batchNumber})` : ""}` },
        causality: input.causalityClassification
          ? [
              {
                assessment: {
                  text: input.causalityClassification,
                },
              },
            ]
          : undefined,
      },
    ],
  };
}

/**
 * Build an HL7 FHIR R4 MeasureReport resource for aggregate coverage / WHO DQA reporting.
 */
export function buildFhirMeasureReport(input: {
  id: string;
  measureUrl: string;
  periodStart: string;
  periodEnd: string;
  organizationName: string;
  groups: Array<{
    code: string;
    display: string;
    numerator: number;
    denominator: number;
  }>;
}): any {
  return {
    resourceType: "MeasureReport",
    id: input.id,
    status: "complete",
    type: "summary",
    measure: input.measureUrl,
    date: new Date().toISOString(),
    reporter: { display: input.organizationName },
    period: {
      start: input.periodStart,
      end: input.periodEnd,
    },
    group: input.groups.map((g) => ({
      code: {
        coding: [
          {
            system: "https://vaxplan.org/fhir/measures",
            code: g.code,
            display: g.display,
          },
        ],
      },
      population: [
        {
          code: {
            coding: [
              {
                system: "http://terminology.hl7.org/CodeSystem/measure-population",
                code: "numerator",
              },
            ],
          },
          count: g.numerator,
        },
        {
          code: {
            coding: [
              {
                system: "http://terminology.hl7.org/CodeSystem/measure-population",
                code: "denominator",
              },
            ],
          },
          count: g.denominator,
        },
      ],
      measureScore:
        g.denominator > 0
          ? { value: Number(((g.numerator / g.denominator) * 100).toFixed(2)), unit: "%" }
          : undefined,
    })),
  };
}

/**
 * Build a fully-linked FHIR R4 transaction Bundle for a single vaccination
 * event. Resources are referenced via urn:uuid: fullUrls; each entry uses
 * a conditional PUT (request.url: ResourceType?identifier=system|value) so
 * re-pushing the same vaccination upserts on the destination FHIR server
 * instead of creating duplicates.
 */
export function buildVaccinationBundle(input: VaccinationBundleInput): any {
  const ids = {
    patient: `urn:uuid:patient-${input.client.id}`,
    location: `urn:uuid:location-${input.facility.id}`,
    practitioner: input.practitioner ? `urn:uuid:practitioner-${input.practitioner.id}` : undefined,
    encounter: `urn:uuid:encounter-vacc-${input.vaccination.id}`,
    immunization: `urn:uuid:immunization-${input.vaccination.id}`,
  };

  const patient = buildPatient(input);
  const location = buildLocation(input);
  const practitioner = buildPractitioner(input);
  const encounter = buildEncounter(input, {
    patientUrn: ids.patient,
    locationUrn: ids.location,
    practitionerUrn: ids.practitioner,
  });
  const immunization = buildImmunization(input, {
    patientUrn: ids.patient,
    locationUrn: ids.location,
    encounterUrn: ids.encounter,
    practitionerUrn: ids.practitioner,
  });

  const conditionalUrl = (resourceType: string, identifier: { system: string; value: string }) =>
    `${resourceType}?identifier=${encodeURIComponent(identifier.system)}|${encodeURIComponent(identifier.value)}`;

  const entries: any[] = [];

  entries.push({
    fullUrl: ids.patient,
    resource: patient,
    request: { method: "PUT", url: conditionalUrl("Patient", patient.identifier[0]) },
  });

  entries.push({
    fullUrl: ids.location,
    resource: location,
    request: { method: "PUT", url: conditionalUrl("Location", location.identifier[0]) },
  });

  if (practitioner) {
    entries.push({
      fullUrl: ids.practitioner!,
      resource: practitioner,
      request: { method: "PUT", url: conditionalUrl("Practitioner", practitioner.identifier[0]) },
    });
  }

  entries.push({
    fullUrl: ids.encounter,
    resource: encounter,
    request: { method: "PUT", url: conditionalUrl("Encounter", encounter.identifier[0]) },
  });

  entries.push({
    fullUrl: ids.immunization,
    resource: immunization,
    request: { method: "PUT", url: conditionalUrl("Immunization", immunization.identifier[0]) },
  });

  return {
    resourceType: "Bundle",
    type: "transaction",
    timestamp: new Date().toISOString(),
    entry: entries,
  };
}

/**
 * Structural validator for the bundles we emit. This is intentionally light:
 * it enforces the R4 fields we actually populate plus a subset of the WHO IMMZ
 * profile constraints (Patient.identifier, Immunization.status=completed,
 * vaccineCode.coding present, patient + encounter references resolvable).
 * A full FHIR validator is out of scope for this task.
 */
export function validateFhirBundle(bundle: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!bundle || typeof bundle !== "object") {
    return { valid: false, errors: ["bundle is not an object"] };
  }
  if (bundle.resourceType !== "Bundle") errors.push("resourceType must be 'Bundle'");
  if (bundle.type !== "transaction") errors.push("Bundle.type must be 'transaction'");
  if (!Array.isArray(bundle.entry) || bundle.entry.length === 0) {
    errors.push("Bundle.entry must be a non-empty array");
    return { valid: false, errors };
  }

  const fullUrls = new Set<string>();
  const byType: Record<string, any[]> = {};

  for (const [i, entry] of bundle.entry.entries()) {
    const where = `entry[${i}]`;
    if (!entry.fullUrl) errors.push(`${where}.fullUrl is required`);
    if (entry.fullUrl) fullUrls.add(entry.fullUrl);
    if (!entry.resource?.resourceType) errors.push(`${where}.resource.resourceType is required`);
    if (!entry.request?.method || !entry.request?.url) {
      errors.push(`${where}.request.method and request.url are required for transaction bundles`);
    }
    if (entry.request?.method === "PUT" && !entry.request.url.includes("identifier=")) {
      errors.push(`${where}.request.url must use a conditional identifier= match for idempotent PUT`);
    }
    const rt = entry.resource?.resourceType;
    if (rt) {
      (byType[rt] ||= []).push(entry.resource);
      if (!Array.isArray(entry.resource.identifier) || entry.resource.identifier.length === 0) {
        errors.push(`${where} (${rt}) must have at least one identifier`);
      }
    }
  }

  // WHO IMMZ subset: Patient + Encounter + Immunization + Location must all be present.
  for (const rt of ["Patient", "Encounter", "Immunization", "Location"]) {
    if (!byType[rt]?.length) errors.push(`Bundle is missing required resource: ${rt}`);
  }

  for (const imm of byType["Immunization"] ?? []) {
    if (imm.status !== "completed") errors.push("Immunization.status must be 'completed'");
    if (!imm.vaccineCode?.coding?.length) errors.push("Immunization.vaccineCode.coding is required");
    if (!imm.patient?.reference) errors.push("Immunization.patient.reference is required");
    if (!imm.occurrenceDateTime) errors.push("Immunization.occurrenceDateTime is required");
    if (imm.patient?.reference && !fullUrls.has(imm.patient.reference)) {
      errors.push(`Immunization.patient.reference '${imm.patient.reference}' does not resolve within bundle`);
    }
    if (imm.encounter?.reference && !fullUrls.has(imm.encounter.reference)) {
      errors.push(`Immunization.encounter.reference '${imm.encounter.reference}' does not resolve within bundle`);
    }
    if (imm.location?.reference && !fullUrls.has(imm.location.reference)) {
      errors.push(`Immunization.location.reference '${imm.location.reference}' does not resolve within bundle`);
    }
  }

  for (const enc of byType["Encounter"] ?? []) {
    if (!enc.status) errors.push("Encounter.status is required");
    if (!enc.class?.code) errors.push("Encounter.class.code is required");
    if (!enc.subject?.reference) errors.push("Encounter.subject.reference is required");
    if (enc.subject?.reference && !fullUrls.has(enc.subject.reference)) {
      errors.push(`Encounter.subject.reference '${enc.subject.reference}' does not resolve within bundle`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * HL7 FHIR R4 adapter.
 *
 * Resources used:
 *   Patient         — for client demographics registration
 *   Immunization    — for individual vaccination records
 *   Encounter       — visit context for the dose
 *   Location        — facility/outreach site where the dose was given
 *   Practitioner    — vaccinator who administered the dose
 *
 * Compatible with:
 *   - OpenMRS FHIR module
 *   - HAPI FHIR
 *   - Google Cloud Healthcare API
 *   - Any standard FHIR R4 server
 *
 * FHIR references:
 *   https://www.hl7.org/fhir/R4/immunization.html
 *   https://www.hl7.org/fhir/R4/patient.html
 *   WHO SMART Guidelines IMMZ: https://www.who.int/teams/digital-health-and-innovation/smart-guidelines
 */
export class FhirR4Adapter implements HisAdapter {
  readonly type = "fhir_r4";
  readonly config: HisIntegrationConfig;

  constructor(config: HisIntegrationConfig) {
    this.config = config;
  }

  getToken(): string {
    return resolveToken(this.config.secretRef);
  }

  private get fhirBase(): string {
    const url = (this.config.fhirBaseUrl ?? `${this.config.baseUrl}/fhir`).trim().replace(/\/+$/, "");
    validateOutboundUrl(url);
    return url;
  }

  async pushImmunizations(records: ImmunizationRecord[]): Promise<HisOperationResult> {
    const startMs = Date.now();
    const errors: string[] = [];
    const warnings: string[] = [];
    let processed = 0;

    try {
      const token = this.getToken();
      if (token === "mock_his_integration_token_for_demo_purposes") {
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: records.length,
          errors: [],
          warnings: ["SIMULATION MODE: HL7 FHIR Bundle posted successfully."],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        };
      }

      // Build a FHIR Bundle (transaction) for batch efficiency
      const entries: any[] = records.map((rec) => ({
        resource: {
          resourceType: "Immunization",
          status: "completed",
          vaccineCode: {
            coding: rec.vaccineCode
              ? [{ system: "http://hl7.org/fhir/sid/cvx", code: rec.vaccineCode, display: rec.vaccineName }]
              : [{ display: rec.vaccineName }],
          },
          patient: rec.clientExternalHisId
            ? { reference: `Patient/${rec.clientExternalHisId}` }
            : { display: "Unknown" },
          occurrenceDateTime: rec.administeredDate,
          lotNumber: rec.batchNumber,
          performer: rec.workerName
            ? [{ actor: { display: rec.workerName } }]
            : undefined,
          location: rec.facilityHmisCode
            ? { identifier: { value: rec.facilityHmisCode } }
            : undefined,
          protocolApplied: [{ doseNumberPositiveInt: rec.doseNumber }],
          extension: rec.vvmStatus
            ? [
                {
                  url: "http://vaxplan.io/fhir/extension/vvm-status",
                  valueString: rec.vvmStatus,
                },
              ]
            : undefined,
        },
        request: { method: "POST", url: "Immunization" },
      }));

      const bundle = {
        resourceType: "Bundle",
        type: "transaction",
        entry: entries,
      };

      const response = await fetch(`${this.fhirBase}/`, {
        method: "POST",
        headers: buildHeaders(token),
        body: JSON.stringify(bundle),
        signal: AbortSignal.timeout(60_000),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`FHIR Bundle POST ${response.status}: ${body}`);
      }

      const responseBundle = await response.json() as { entry?: { response?: { status?: string } }[] };
      for (const entry of responseBundle.entry ?? []) {
        const status = entry?.response?.status ?? "";
        if (status.startsWith("2")) {
          processed++;
        } else {
          errors.push(`FHIR entry status: ${status}`);
        }
      }
      if (processed === 0 && errors.length === 0) {
        processed = records.length; // server didn't echo entry statuses — assume success
      }

      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: errors.length === 0,
        recordsProcessed: processed,
        errors,
        warnings,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: [...errors, err.message ?? String(err)],
        warnings,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async pushPatient(record: PatientRecord): Promise<HisOperationResult> {
    const startMs = Date.now();

    try {
      const token = this.getToken();
      if (token === "mock_his_integration_token_for_demo_purposes") {
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: 1,
          errors: [],
          warnings: ["SIMULATION MODE: HL7 FHIR Patient registered successfully."],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        };
      }

      const fhirPatient: any = {
        resourceType: "Patient",
        name: record.lastName
          ? [{ family: record.lastName, given: [record.firstName] }]
          : [{ text: record.firstName }],
        gender: record.gender ?? "unknown",
        birthDate: record.dateOfBirth,
        identifier: record.facilityHmisCode
          ? [{ system: "http://vaxplan.io/fhir/identifier/hmis", value: record.facilityHmisCode }]
          : undefined,
        extension: [
          {
            url: "http://vaxplan.io/fhir/extension/tenant-code",
            valueString: record.tenantCode,
          },
        ],
      };

      const method = record.externalHisId ? "PUT" : "POST";
      const url = record.externalHisId
        ? `${this.fhirBase}/Patient/${record.externalHisId}`
        : `${this.fhirBase}/Patient`;

      const response = await fetch(url, {
        method,
        headers: buildHeaders(token),
        body: JSON.stringify(fhirPatient),
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`FHIR Patient ${method} ${response.status}: ${body}`);
      }

      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: true,
        recordsProcessed: 1,
        errors: [],
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: [err.message ?? String(err)],
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    }
  }

  /**
   * Export a single vaccination event as a fully-linked FHIR R4 transaction
   * Bundle (Patient + Encounter + Immunization + Location + Practitioner).
   *
   * Idempotent: every entry is a conditional PUT keyed by tenant-namespaced
   * identifier, so re-running the export upserts on the destination server
   * instead of duplicating resources.
   *
   * Includes a fast retry with exponential backoff (3 attempts) for transient
   * network/5xx failures; persistent failures are reported in the result so
   * callers can route them to a dead-letter queue.
   */
  async exportVaccinationBundle(
    input: VaccinationBundleInput,
  ): Promise<HisOperationResult & { bundle: any; response?: any; validation: { valid: boolean; errors: string[] } }> {
    const startMs = Date.now();
    const bundle = buildVaccinationBundle(input);
    const validation = validateFhirBundle(bundle);

    if (!validation.valid) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: validation.errors,
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
        bundle,
        validation,
      };
    }

    const token = this.getToken();
    if (token === "mock_his_integration_token_for_demo_purposes") {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: true,
        recordsProcessed: bundle.entry.length,
        errors: [],
        warnings: ["SIMULATION MODE: vaccination bundle assembled but not posted (no destination token)."],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
        bundle,
        response: { simulated: true, entry: bundle.entry.map((e: any) => ({ response: { status: "201 Created" } })) },
        validation,
      };
    }

    const maxAttempts = 3;
    let lastErr: string | null = null;
    let responseJson: any = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await fetch(`${this.fhirBase}/`, {
          method: "POST",
          headers: buildHeaders(token),
          body: JSON.stringify(bundle),
          signal: AbortSignal.timeout(60_000),
        });

        const body = await response.text();
        if (!response.ok) {
          lastErr = `FHIR transaction POST ${response.status}: ${body}`;
          // Retry only on transient 5xx / 408 / 429
          if (response.status >= 500 || response.status === 408 || response.status === 429) {
            if (attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt - 1)));
              continue;
            }
          }
          break;
        }

        try { responseJson = JSON.parse(body); } catch { responseJson = { raw: body }; }
        return {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: bundle.entry.length,
          errors: [],
          warnings: [],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
          bundle,
          response: responseJson,
          validation,
        };
      } catch (err: any) {
        lastErr = err?.message ?? String(err);
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 250 * Math.pow(2, attempt - 1)));
          continue;
        }
      }
    }

    // All attempts exhausted — dead-letter signal in result
    return {
      integrationId: this.config.id,
      integrationLabel: this.config.label,
      success: false,
      recordsProcessed: 0,
      errors: [lastErr ?? "FHIR transaction POST failed", `Exhausted ${maxAttempts} attempts — route to dead-letter queue`],
      warnings: [],
      durationMs: Date.now() - startMs,
      timestamp: new Date().toISOString(),
      bundle,
      validation,
    };
  }

  async pullOrgUnits(): Promise<{ result: HisOperationResult; orgUnits: OrgUnitRecord[] }> {
    // FHIR Organization resource represents org units
    const startMs = Date.now();
    const orgUnits: OrgUnitRecord[] = [];

    try {
      const token = this.getToken();
      if (token === "mock_his_integration_token_for_demo_purposes") {
        return {
          result: {
            integrationId: this.config.id,
            integrationLabel: this.config.label,
            success: true,
            recordsProcessed: 2,
            errors: [],
            warnings: ["SIMULATION MODE: HL7 FHIR Organizations pulled successfully."],
            durationMs: Date.now() - startMs,
            timestamp: new Date().toISOString(),
          },
          orgUnits: [
            { dhis2Id: "fhir-org-1", name: "FHIR Mock Facility 1", level: 4 },
            { dhis2Id: "fhir-org-2", name: "FHIR Mock Facility 2", level: 4 },
          ],
        };
      }
      const url = `${this.fhirBase}/Organization?type=HealthcareService&_count=500`;
      const response = await fetch(url, {
        headers: buildHeaders(token),
        signal: AbortSignal.timeout(60_000),
      });

      if (!response.ok) {
        throw new Error(`FHIR Organization GET ${response.status}: ${await response.text()}`);
      }

      const bundle = await response.json() as { entry?: { resource?: any }[] };
      for (const entry of bundle.entry ?? []) {
        const org = entry.resource;
        if (!org?.id) continue;
        orgUnits.push({
          dhis2Id: org.id,
          dhis2Code: org.identifier?.[0]?.value,
          name: org.name ?? "Unknown",
          level: 4,
          parentId: org.partOf?.reference?.split("/")[1],
        });
      }

      return {
        result: {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: true,
          recordsProcessed: orgUnits.length,
          errors: [],
          warnings: [],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        },
        orgUnits,
      };
    } catch (err: any) {
      return {
        result: {
          integrationId: this.config.id,
          integrationLabel: this.config.label,
          success: false,
          recordsProcessed: 0,
          errors: [err.message ?? String(err)],
          warnings: [],
          durationMs: Date.now() - startMs,
          timestamp: new Date().toISOString(),
        },
        orgUnits: [],
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Generic HMIS REST Adapter
// ---------------------------------------------------------------------------

/**
 * Country-specific HMIS generic REST adapter.
 *
 * Suitable for national systems that expose a non-standard REST API,
 * e.g. Zambia SmartCare, PNG eNHIS, or custom MOH APIs.
 *
 * The adapter POSTs a VaxPlan-structured JSON payload to the configured
 * endpoint. The receiving system is responsible for parsing it.
 *
 * Payload envelope:
 * {
 *   "source": "VaxPlan",
 *   "tenantCode": "SSD",
 *   "pushTimestamp": "2024-05-22T12:00:00Z",
 *   "immunizations": [...] | undefined,
 *   "patient": {...} | undefined
 * }
 */
export class HmisGenericAdapter implements HisAdapter {
  readonly type = "hmis_generic";
  readonly config: HisIntegrationConfig;

  constructor(config: HisIntegrationConfig) {
    this.config = config;
  }

  getToken(): string {
    return resolveToken(this.config.secretRef);
  }

  private async postPayload(payload: object): Promise<{ ok: boolean; status: number; body: string }> {
    const token = this.getToken();
    if (token === "mock_his_integration_token_for_demo_purposes") {
      // Simulate mock success immediately
      return { ok: true, status: 200, body: JSON.stringify({ message: "SIMULATION SUCCESS", source: "Mock REST Gateway" }) };
    }
    validateOutboundUrl(this.config.baseUrl);
    const response = await fetch(this.config.baseUrl, {
      method: "POST",
      headers: buildHeaders(token),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await response.text();
    return { ok: response.ok, status: response.status, body };
  }

  async pushImmunizations(records: ImmunizationRecord[]): Promise<HisOperationResult> {
    const startMs = Date.now();
    try {
      const { ok, status, body } = await this.postPayload({
        source: "VaxPlan",
        tenantCode: records[0]?.tenantCode ?? "UNKNOWN",
        pushTimestamp: new Date().toISOString(),
        immunizations: records,
      });

      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: ok,
        recordsProcessed: ok ? records.length : 0,
        errors: ok ? [] : [`HMIS Generic POST ${status}: ${body}`],
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: [err.message ?? String(err)],
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async pushPatient(record: PatientRecord): Promise<HisOperationResult> {
    const startMs = Date.now();
    try {
      const { ok, status, body } = await this.postPayload({
        source: "VaxPlan",
        tenantCode: record.tenantCode,
        pushTimestamp: new Date().toISOString(),
        patient: record,
      });

      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: ok,
        recordsProcessed: ok ? 1 : 0,
        errors: ok ? [] : [`HMIS Generic Patient POST ${status}: ${body}`],
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: [err.message ?? String(err)],
        warnings: [],
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async pullOrgUnits(): Promise<{ result: HisOperationResult; orgUnits: OrgUnitRecord[] }> {
    return {
      result: {
        integrationId: this.config.id,
        integrationLabel: this.config.label,
        success: false,
        recordsProcessed: 0,
        errors: ["pullOrgUnits is not supported by the generic HMIS adapter."],
        warnings: [],
        durationMs: 0,
        timestamp: new Date().toISOString(),
      },
      orgUnits: [],
    };
  }
}

// ---------------------------------------------------------------------------
// Adapter Factory
// ---------------------------------------------------------------------------

/**
 * Create the correct adapter instance from an integration config.
 */
export function createHisAdapter(config: HisIntegrationConfig): HisAdapter {
  switch (config.type) {
    case "dhis2":
      return new Dhis2Adapter(config);
    case "fhir_r4":
      return new FhirR4Adapter(config);
    case "hmis_generic":
      return new HmisGenericAdapter(config);
    default:
      throw new Error(`Unknown HIS adapter type: "${(config as any).type}"`);
  }
}

export async function testDhis2Connection(config: HisIntegrationConfig): Promise<{
  success: boolean;
  version?: string;
  checks: Array<{ key: string; success: boolean; message: string }>;
}> {
  const checks: Array<{ key: string; success: boolean; message: string }> = [];
  if (config.type !== "dhis2") {
    return { success: false, checks: [{ key: "type", success: false, message: "Integration is not DHIS2." }] };
  }
  if (!config.dhis2RootOrgUnit) checks.push({ key: "rootOrgUnit", success: false, message: "Root organisation-unit UID is required." });
  if (!config.dhis2DataSetUid) checks.push({ key: "dataSet", success: false, message: "Immunization data-set UID is required." });
  if (!Number.isInteger(config.dhis2FacilityOrgUnitLevel) || (config.dhis2FacilityOrgUnitLevel ?? 0) < 1) {
    checks.push({ key: "facilityLevel", success: false, message: "Facility organisation-unit level must be a positive integer." });
  }

  let token: string;
  try {
    token = resolveToken(config.secretRef, config.simulationMode);
  } catch (err: any) {
    checks.push({ key: "credential", success: false, message: err.message });
    return { success: false, checks };
  }
  if (token === "mock_his_integration_token_for_demo_purposes") {
    checks.push({ key: "simulation", success: true, message: "Explicit simulation mode is enabled; no country instance was contacted." });
    return { success: checks.every((c) => c.success), version: "simulation", checks };
  }

  const baseUrl = normalizeDhis2BaseUrl(config.baseUrl);
  const headers = buildDhis2Headers(token, config.authScheme);
  let version: string | undefined;
  try {
    const response = await fetch(`${baseUrl}/api/system/info`, { headers, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const info = await response.json() as { version?: string };
    version = info.version;
    checks.push({ key: "connection", success: true, message: `Connected${version ? ` to DHIS2 ${version}` : " to DHIS2"}.` });
  } catch (err: any) {
    checks.push({ key: "connection", success: false, message: `Connection failed: ${err.message ?? String(err)}` });
    return { success: false, checks };
  }

  for (const [key, resource, uid, label] of [
    ["rootOrgUnit", "organisationUnits", config.dhis2RootOrgUnit, "root organisation unit"],
    ["dataSet", "dataSets", config.dhis2DataSetUid, "immunization data set"],
  ] as const) {
    if (!uid) continue;
    try {
      const response = await fetch(`${baseUrl}/api/${resource}/${encodeURIComponent(uid)}?fields=id,name`, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const item = await response.json() as { name?: string };
      checks.push({ key, success: true, message: `${label} found${item.name ? `: ${item.name}` : ""}.` });
    } catch (err: any) {
      checks.push({ key, success: false, message: `${label} check failed: ${err.message ?? String(err)}` });
    }
  }
  return { success: checks.every((c) => c.success), version, checks };
}

// ---------------------------------------------------------------------------
// HIS Interoperability Service (facade used by routes)
// ---------------------------------------------------------------------------

/**
 * Parse and validate the hisIntegrations array from tenant settings.
 */
export function parseHisIntegrations(
  tenantSettings: Record<string, any> | null | undefined,
): HisIntegrationConfig[] {
  if (!tenantSettings?.hisIntegrations) return [];
  if (!Array.isArray(tenantSettings.hisIntegrations)) return [];

  return tenantSettings.hisIntegrations
    .filter(
      (cfg: any) =>
        cfg &&
        typeof cfg.id === "string" &&
        typeof cfg.type === "string" &&
        typeof cfg.baseUrl === "string" &&
        typeof cfg.secretRef === "string",
    )
    .map((cfg: any) => ({
      ...cfg,
      baseUrl: cfg.type === "dhis2" ? normalizeDhis2BaseUrl(cfg.baseUrl) : cfg.baseUrl.replace(/\/+$/, ""),
      authScheme: cfg.authScheme ?? "bearer",
      dhis2FacilityOrgUnitLevel: cfg.dhis2FacilityOrgUnitLevel ?? 4,
      simulationMode: cfg.simulationMode === true,
    } as HisIntegrationConfig));
}

/**
 * Get integration status — returns metadata without exposing secrets.
 */
export function getIntegrationStatus(
  integrations: HisIntegrationConfig[],
): Array<{
  id: string;
  type: string;
  label: string;
  enabled: boolean;
  hasToken: boolean;
  baseUrl: string;
  dhis2RootOrgUnit?: string;
  dhis2DataSetUid?: string;
  dhis2FacilityOrgUnitLevel?: number;
  authScheme?: string;
  simulationMode: boolean;
  ready: boolean;
}> {
  return integrations.map((cfg) => ({
    id: cfg.id,
    type: cfg.type,
    label: cfg.label,
    enabled: cfg.enabled,
    hasToken: Boolean(process.env[cfg.secretRef]),
    baseUrl: cfg.baseUrl,
    dhis2RootOrgUnit: cfg.dhis2RootOrgUnit,
    dhis2DataSetUid: cfg.dhis2DataSetUid,
    dhis2FacilityOrgUnitLevel: cfg.dhis2FacilityOrgUnitLevel,
    authScheme: cfg.authScheme,
    simulationMode: cfg.simulationMode === true,
    ready: Boolean(
      cfg.enabled &&
      (process.env[cfg.secretRef] || cfg.simulationMode) &&
      (cfg.type !== "dhis2" || (
        cfg.dhis2RootOrgUnit &&
        cfg.dhis2DataSetUid &&
        cfg.dhis2FacilityOrgUnitLevel
      )),
    ),
  }));
}
