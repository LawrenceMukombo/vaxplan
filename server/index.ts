// Default NODE_ENV to production if not explicitly set
if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

// Load .env file for local development (Node 20.12+ built-in, no dotenv package needed)
// This runs before any other imports that touch process.env (e.g. db.ts checks DATABASE_URL).
try {
  (process as any).loadEnvFile?.();
} catch {
  // .env file is optional - silently skip if not present (e.g. production with real env vars)
}
import express, { type Request, Response, NextFunction } from "express";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import compression from "compression";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { getSession } from "./auth";
import { isInternalError } from "./errorUtils";
import { setupRealtime, realtimeBroadcastMiddleware, closeRealtime } from "./services/realtime";
import { redactSensitiveFields } from "./logger";
import { startPopulationRefreshScheduler } from "./jobs/populationRefresh";
import { startSessionArchiveScheduler } from "./jobs/sessionArchive";
import { startStockAlertDigestScheduler } from "./jobs/stockAlertDigest";
import { startSupervisionDigestScheduler } from "./jobs/supervisionDigest";
import { startApprovalScheduler } from "./jobs/approvalScheduler";
import { startMicroplanApprovalCron } from "./jobs/microplanApprovalCron";
import { seedDemoOperational } from "./migrations/006-seed-demo-operational";
/* Original Code commented out for backward-compatibility:
import { applyPerfIndexes } from "./migrations/011-perf-indexes";
*/
import { applyPerfIndexes } from "./migrations/011-perf-indexes";
import { applyVillageColumns } from "./migrations/013-village-route-columns";
import { applyOutreachColumns } from "./migrations/014-outreach-columns";
import { applyMicroplanApprovalColumns } from "./migrations/015-microplan-approval-columns";
import { applySessionsTable } from "./migrations/016-sessions-table";
import { applyWikiPages } from "./migrations/017-wiki-pages";
import { promoteAdminUser } from "./migrations/018-promote-admin";
import { applyNewUserRoles } from "./migrations/019-new-user-roles";
import { up as applyColdChainEquipment } from "./migrations/020-cold-chain-equipment";
import { up as applyStockNormalization } from "./migrations/021-normalize-stock-vaccine-names";
import { up as applyResearchHubSchema } from "./migrations/022-research-hub-schema";
import { applySafeGeometryFixes } from "./migrations/023-safe-geometry";
import { applySettlementsGisMigration } from "./migrations/024-settlements-gis-microplanning";
import { applyPolygonPlanningMigration } from "./migrations/026-polygon-planning";
import { applyPolygonLifecycleMigration } from "./migrations/028-polygon-lifecycle";
import { upsertPolygonPermissionsForAllTenants } from "./migrations/029-polygon-permissions-all-tenants";
import { applyMicroplanVersionControlMigration } from "./migrations/030-microplan-version-control";
import { applyMinimumPlanDevelopmentDaysMigration } from "./migrations/036-minimum-plan-development-days";
import { upsertMicroplanVersionPermissionsForAllTenants } from "./migrations/031-microplan-version-permissions";
import { applyRiskAssessmentSchema } from "./migrations/032-risk-assessment-schema";
import { applyRiskPermissionsAndSeed } from "./migrations/033-risk-permissions-and-seed";
import { applyRiskDirectEntrySchema } from "./migrations/034-risk-direct-entry";
import { seedVgieRules } from "./migrations/025-seed-reference-data";
import { runMigration as runCatalogueMigration } from "./migrations/020-catalogue-migration";
import { realignIdentitySequences } from "./services/identitySequences";
import { applySupervisionTemplatesSeed } from "./migrations/028-supervision-templates-seed";
import { applyStockLedgerColumnsMigration } from "./migrations/027-stock-ledger-columns";
import { applyClientsColumns } from "./migrations/037-clients-columns";
import { applyCleanupUppercaseFacilities } from "./migrations/038-cleanup-uppercase-facilities";
const app = express();
const httpServer = createServer(app);
// Schema and data migrations are deployment operations, not web-server startup
// work. Running dozens of them concurrently here can leave an idle transaction
// holding enough locks to make even authentication queries fail. Opt in only
// from a controlled migration/deployment process.
const runDbBootstrap =
  process.env.RUN_DB_BOOTSTRAP === "1" &&
  process.env.SKIP_DB_BOOTSTRAP !== "1";
const skipDbBootstrap = !runDbBootstrap;
const skipBackgroundJobs = process.env.SKIP_BACKGROUND_JOBS === "1";
const sessionMiddleware = getSession();
declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}
app.disable("x-powered-by");
app.set("trust proxy", 1);
// Enforce HTTPS in production
app.use((req, res, next) => {
  if (process.env.NODE_ENV === "production" && req.headers["x-forwarded-proto"] && req.headers["x-forwarded-proto"] !== "https") {
    return res.redirect(301, `https://${req.headers.host}${req.url}`);
  }
  next();
});
// --- HTTP Security Headers ---
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});
// --- Gzip compression ---
// Must be the FIRST middleware so every response (API + static) is compressed.
// On a slow mobile connection (MTN hotspot) this can reduce sync/pull payloads
// from 1-2 MB down to 80-200 KB - a 5-10x speed improvement on large datasets.
app.use(compression({ level: 6, threshold: 1024 }));
// --- Body Parsers ---
// Bulk routes (offline sync push, bulk imports, raster/geotiff payloads) receive a 50MB allowance.
// All standard API routes are capped at 5MB to mitigate JSON memory-exhaustion DoS attacks.
const bulkBodyParser = express.json({
  limit: "50mb",
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
});
app.use(["/api/sync/push", "/api/clients/import", "/api/resources/geotiff", "/api/geotiff"], bulkBodyParser);

app.use(
  express.json({
    limit: "5mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: false, limit: "5mb" }));

// --- Correlation ID & Lightweight Operational Metrics ---
const metricsCounters = {
  requestsTotal: 0,
  errors5xxTotal: 0,
  rateLimitedTotal: 0,
};

app.use((req, res, next) => {
  const incomingId = req.headers["x-request-id"];
  const requestId =
    typeof incomingId === "string" && incomingId.trim().length > 0 && incomingId.length <= 128
      ? incomingId.trim()
      : crypto.randomUUID();
  (req as any).requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => {
    metricsCounters.requestsTotal += 1;
    if (res.statusCode >= 500) metricsCounters.errors5xxTotal += 1;
  });
  next();
});

// --- Lightweight Sliding-Window Rate Limiter for Sensitive API Paths ---
const sensitiveRateBuckets = new Map<string, { count: number; resetAt: number }>();
app.use((req, res, next) => {
  const p = req.path;
  let limit = 0;
  let windowMs = 15 * 60 * 1000;
  if (p === "/api/auth/change-password" || p === "/api/sso/discover") {
    limit = 20;
  } else if (p.startsWith("/api/ai/")) {
    limit = 60;
  } else if (p === "/api/research/upload") {
    limit = 30;
  }
  if (limit === 0) return next();

  const ip = String(req.ip || req.socket?.remoteAddress || "unknown");
  const key = `${ip}:${p.split("/").slice(0, 4).join("/")}`;
  const now = Date.now();
  const bucket = sensitiveRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    sensitiveRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return next();
  }
  if (bucket.count >= limit) {
    metricsCounters.rateLimitedTotal += 1;
    return res.status(429).json({ message: "Too many requests. Please try again later." });
  }
  bucket.count += 1;
  next();
});

// ─── Health, Readiness & Metrics Probes ──────────────────────────────────────
// Fast liveness probe (no external dependencies)
app.get("/healthz", (_req, res) => {
  res.json({ status: "alive", uptimeSeconds: Math.floor(process.uptime()), timestamp: new Date().toISOString() });
});

// Readiness probe (verifies PostgreSQL and optional Redis)
app.get("/readyz", async (_req, res) => {
  try {
    const { checkDbHealth } = await import("./db");
    const dbOk = await checkDbHealth();
    let redisOk = true;
    if (process.env.REDIS_URL?.trim()) {
      try {
        const Redis = (await import("ioredis")).default;
        const r = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 2000, lazyConnect: true });
        await r.connect();
        await r.ping();
        r.disconnect();
      } catch {
        redisOk = false;
      }
    }
    const ready = dbOk && redisOk;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      checks: { database: dbOk ? "ok" : "error", redis: process.env.REDIS_URL?.trim() ? (redisOk ? "ok" : "error") : "disabled" },
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({ status: "not_ready" });
  }
});

// Prometheus text exposition metrics (restricted to loopback in production)
app.get("/metrics", (req, res) => {
  const ip = String(req.ip || req.socket?.remoteAddress || "");
  const isLoopback = ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
  if (process.env.NODE_ENV === "production" && !isLoopback && !(req as any).user?.isPlatformAdmin) {
    return res.status(403).send("Forbidden");
  }
  const mem = process.memoryUsage();
  res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  res.send(
    [
      "# HELP vaxplan_http_requests_total Total HTTP requests handled",
      "# TYPE vaxplan_http_requests_total counter",
      `vaxplan_http_requests_total ${metricsCounters.requestsTotal}`,
      "# HELP vaxplan_http_errors_5xx_total Total 5xx HTTP responses",
      "# TYPE vaxplan_http_errors_5xx_total counter",
      `vaxplan_http_errors_5xx_total ${metricsCounters.errors5xxTotal}`,
      "# HELP vaxplan_http_rate_limited_total Total 429 rate-limited requests",
      "# TYPE vaxplan_http_rate_limited_total counter",
      `vaxplan_http_rate_limited_total ${metricsCounters.rateLimitedTotal}`,
      "# HELP vaxplan_process_rss_bytes Resident set size in bytes",
      "# TYPE vaxplan_process_rss_bytes gauge",
      `vaxplan_process_rss_bytes ${mem.rss}`,
      "# HELP vaxplan_process_heap_used_bytes V8 heap used in bytes",
      "# TYPE vaxplan_process_heap_used_bytes gauge",
      `vaxplan_process_heap_used_bytes ${mem.heapUsed}`,
      "# HELP vaxplan_process_uptime_seconds Process uptime in seconds",
      "# TYPE vaxplan_process_uptime_seconds gauge",
      `vaxplan_process_uptime_seconds ${Math.floor(process.uptime())}`,
      "",
    ].join("\n"),
  );
});

// Returns database connectivity status. Never exposes internal error details.
// Registered early so it works even if later middleware/routes fail to load.
app.get("/api/health", async (_req, res) => {
  try {
    const { checkDbHealth } = await import("./db");
    const dbOk = await checkDbHealth();
    if (dbOk) {
      res.json({ status: "ok", timestamp: new Date().toISOString() });
    } else {
      res.status(503).json({ status: "unavailable", message: "Service temporarily unavailable. Please try again shortly." });
    }
  } catch {
    res.status(503).json({ status: "unavailable", message: "Service temporarily unavailable. Please try again shortly." });
  }
});
// --- CORS for packaged native apps ---
// The web app is same-origin and needs no CORS. The packaged Android
// (Capacitor) and Windows (Electron) shells, however, load their UI from a
// local origin and call this server cross-origin, so we must explicitly allow
// those origins (with credentials so the session cookie flows).
//
// Explicit allowlist only. The web app is same-origin and never needs CORS.
// Only the packaged native shells (which load from these fixed local origins)
// are allowed to make cross-origin credentialed requests.
const NATIVE_ALLOWED_ORIGINS = new Set<string>([
  "https://localhost", // Capacitor Android (androidScheme: "https")
  "capacitor://localhost", // Capacitor (iOS / alt scheme)
  "app://local", // Electron packaged app (custom secure scheme)
  // Electron dev (loadURL to dev server) - development only, never expand the
  // credentialed CORS surface to a localhost origin in production.
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5000"]),
]);
function isAllowedCorsOrigin(origin: string): boolean {
  return NATIVE_ALLOWED_ORIGINS.has(origin);
}
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedCorsOrigin(origin)) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
    res.header(
      "Access-Control-Allow-Methods",
      "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    );
    res.header(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, x-tenant-id, x-release-token, x-requested-with",
    );
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
  }
  next();
});

// ─── CSRF Defense for Mutating API Routes ────────────────────────────────────
// Mitigates cross-site request forgery by enforcing origin / referer checks
// and custom header validation on all state-changing API operations.
// Exempts public endpoints (like login / password reset / SSO) and native apps.
app.use((req: Request, res: Response, next: NextFunction) => {
  const mutatingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
  if (!mutatingMethods.has(req.method) || !req.path.startsWith("/api")) {
    return next();
  }

  // Exempt public auth & webhook endpoints that do not rely on pre-existing session cookies
  const exemptPrefixes = [
    "/api/auth/login-password",
    "/api/auth/request-password-reset",
    "/api/auth/reset-password",
    "/api/auth/verify-reset-token",
    "/api/public",
    "/api/sso",
    "/api/login",
  ];
  if (exemptPrefixes.some((prefix) => req.path.startsWith(prefix))) {
    return next();
  }

  // 1. Sec-Fetch-Site check (standards-compliant browser guard)
  const secFetchSite = req.headers["sec-fetch-site"];
  if (secFetchSite === "cross-site") {
    const origin = req.headers.origin;
    if (!origin || !isAllowedCorsOrigin(origin)) {
      return res.status(403).json({
        success: false,
        error: "Cross-site request blocked (CSRF protection)",
      });
    }
  }

  // 2. Origin header check if present
  const origin = req.headers.origin;
  const host = req.headers.host;

  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = origin;
    }

    const isSameHost = Boolean(host && originHost === host);
    const isAllowedNative = isAllowedCorsOrigin(origin);

    if (!isSameHost && !isAllowedNative) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Request origin not allowed (CSRF protection)",
      });
    }
    return next();
  }

  // 3. Referer header check if origin is omitted
  const referer = req.headers.referer;
  if (referer) {
    try {
      const refererHost = new URL(referer).host;
      if (host && refererHost !== host) {
        return res.status(403).json({
          success: false,
          error: "Forbidden: Request referer not allowed (CSRF protection)",
        });
      }
    } catch {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Malformed request referer",
      });
    }
    return next();
  }

  // 4. Fallback for clients without origin/referer: allow if carrying custom header or JSON/multipart content
  const customHeader =
    req.headers["x-requested-with"] ||
    req.headers["x-tenant-id"] ||
    req.headers["x-release-token"] ||
    req.headers["authorization"];
  const contentType = req.headers["content-type"] || "";
  const isSafeType =
    contentType.includes("application/json") ||
    contentType.includes("multipart/form-data");

  if (customHeader || isSafeType) {
    return next();
  }

  return res.status(403).json({
    success: false,
    error: "Forbidden: Missing origin validation headers",
  });
});
import { log } from "./logger";
export { log };
// Helper to inspect payloads without blocking the Event Loop or stdout with large JSON strings
function inspectPayload(payload: any): string {
  if (payload === null || payload === undefined) return "";
  if (Array.isArray(payload)) {
    if (payload.length > 5) {
      return `[Array of ${payload.length} items]`;
    }
  } else if (typeof payload === "object") {
    if (Array.isArray(payload.data) && payload.data.length > 5) {
      return `{ success: ${payload.success}, data: [Array of ${payload.data.length} items] }`;
    }
    const keys = Object.keys(payload);
    if (keys.length > 10) {
      return `[Object with ${keys.length} keys]`;
    }
  }
  const safePayload = redactSensitiveFields(payload);
  const str = JSON.stringify(safePayload);
  return str.length > 300 ? `[Payload of ${str.length} chars]` : str;
}
/* Original middleware commented out to prevent event loop blocks and comply with Rule 2:
app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // Only include the response body in the log for small payloads.
      // Stringifying a 10 000-row sync/pull response causes ~50 ms of
      // CPU overhead per request and floods the console with MB of JSON.
      const contentLen = parseInt(res.getHeader("content-length") as string || "0", 10);
      const logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      log(contentLen > 0 && contentLen < 2048
        ? logLine + " :: [see response]"
        : logLine);
    }
  });
  next();
});
*/
// Updated high-performance request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;
  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${inspectPayload(capturedJsonResponse)}`;
      }
      log(logLine);
    }
  });
  next();
});
// Broadcast a tenant-scoped "changed" poke after any successful mutating /api
// request so other connected clients can pull immediately (see services/realtime).
app.use(realtimeBroadcastMiddleware);
async function backfillClientIds() {
  try {
    const { clients, facilities, districts, provinces } = await import("../shared/schema");
    const { db } = await import("./db");
    const { sql, isNull, eq, and } = await import("drizzle-orm");
    const { getInitials, computeCheckDigit } = await import("./routes");
    const pendingClients = await db
      .select()
      .from(clients)
      .where(isNull(clients.clientId));
    if (pendingClients.length === 0) {
      return;
    }
    log(`Found ${pendingClients.length} clients needing Client ID backfill.`, "backfill");
    for (const client of pendingClients) {
      const [facInfo] = await db
        .select({
          facilityName: facilities.name,
          districtName: districts.name,
          provinceName: provinces.name,
        })
        .from(facilities)
        .innerJoin(districts, eq(facilities.districtId, districts.id))
        .innerJoin(provinces, eq(districts.provinceId, provinces.id))
        .where(eq(facilities.id, client.facilityId))
        .limit(1);
      const provInit = getInitials(facInfo?.provinceName || "PRV");
      const distInit = getInitials(facInfo?.districtName || "DST");
      const hfInit = getInitials(facInfo?.facilityName || "FAC");
      const regYear = client.createdAt ? new Date(client.createdAt).getFullYear() : new Date().getFullYear();
      const [maxClient] = await db
        .select({ maxSerial: sql<number>`MAX(${clients.serialNumber})` })
        .from(clients)
        .where(
          and(
            eq(clients.facilityId, client.facilityId),
            eq(clients.registrationYear, regYear),
            eq(clients.tenantId, client.tenantId)
          )
        );
      const serialNum = (maxClient?.maxSerial ?? 0) + 1;
      const serialStr = String(serialNum).padStart(4, "0");
      const prefix = `${provInit}-${distInit}-${hfInit}-${regYear}-${serialStr}`;
      const checkDigit = computeCheckDigit(prefix);
      const generatedClientId = `${prefix}-${checkDigit}`;
      await db
        .update(clients)
        .set({
          clientId: generatedClientId,
          serialNumber: serialNum,
          registrationYear: regYear,
        })
        .where(eq(clients.id, client.id));
    }
    log(`Successfully backfilled ${pendingClients.length} Client IDs.`, "backfill");
  } catch (error) {
    log(`Client ID backfill failed: ${error}`, "backfill");
  }
}
(async () => {
  if (skipDbBootstrap) {
    log("DB bootstrap disabled: skipping early identity sequence realignment", "db");
  } else {
    try {
      const { db } = await import("./db");
      await realignIdentitySequences(db as any);
      log("identity sequences realigned before route startup", "db");
      await applyMicroplanApprovalColumns();
      await applyStockLedgerColumnsMigration(db as any);
      await applyClientsColumns();
      log("critical table columns (microplans, stock_transactions, clients) ensured", "db");
    } catch (err: any) {
      log(`early schema columns ensure warning: ${err?.message ?? err}`, "db");
    }
  }

  await registerRoutes(httpServer, app, sessionMiddleware);
  // Run backfill asynchronously in the background so as not to block startup
  if (skipDbBootstrap) {
    log("DB bootstrap disabled: skipping client ID backfill", "db");
  } else {
    backfillClientIds().catch((err) => log(`Background backfill failed: ${err}`, "backfill"));
  }
  // Additive remote sensing routes (zero-touch to routes.ts)
  const { registerRemoteSensingRoutes } = await import("./services/remoteSensingService");
  registerRemoteSensingRoutes(app);
  // Reporting Engine - standalone module at /api/reports
  const { reportsRouter } = await import("./routes/reports");
  app.use("/api/reports", reportsRouter);
  // VPD Surveillance Engine
  const { surveillanceRouter } = await import("./routes/surveillance");
  app.use("/api/surveillance", surveillanceRouter);
  // GIS Advanced Polygons
  const { gisPolygonsRouter } = await import("./routes/gisPolygons");
  app.use("/api/gis/polygons", gisPolygonsRouter);
  // Self-Hosted MapLibre Vector Styles & GIS Infrastructure Health
  const { mapStylesRouter } = await import("./routes/mapStyles");
  app.use("/api/maps", mapStylesRouter);
  app.use("/api/health/maps", (req, res) => res.redirect("/api/maps/health"));
  app.use("/api/health/tiles", (req, res) => res.redirect("/api/maps/health"));
  if (skipDbBootstrap) {
    log("DB bootstrap disabled: skipping startup migrations and schema/data ensure jobs", "db");
  } else {
  applyPerfIndexes()
    .then(() => log("perf indexes applied", "db"))
    .catch((err) => log(`perf indexes warning: ${err?.message ?? err}`, "db"));
  applyVillageColumns()
    .then(() => log("village route columns migration complete", "db"))
    .catch((err) => log(`village columns warning: ${err?.message ?? err}`, "db"));
  applyOutreachColumns()
    .then(() => log("outreach columns migration complete", "db"))
    .catch((err) => log(`outreach columns warning: ${err?.message ?? err}`, "db"));
  // applyMicroplanApprovalColumns() intentionally omitted here: it already runs
  // in the controlled bootstrap block before routes are registered.
  applyMinimumPlanDevelopmentDaysMigration()
    .then(() => log("minimum plan development period defaulted to seven days", "db"))
    .catch((err) => log(`minimum plan development period warning: ${err?.message ?? err}`, "db"));
  applySessionsTable()
    .then(() => log("sessions table ensured", "db"))
    .catch((err) => log(`sessions table warning: ${err?.message ?? err}`, "db"));
  applyWikiPages()
    .then(() => log("wiki pages table ensured", "db"))
    .catch((err) => log(`wiki pages warning: ${err?.message ?? err}`, "db"));
  // Self-healing: ensure the primary platform administrator has the correct
  // role and flags on every startup. Idempotent - no-op if already correct.
  promoteAdminUser()
    .then(() => log("admin user promotion check complete", "db"))
    .catch((err) => log(`admin promotion warning: ${err?.message ?? err}`, "db"));
  // Add new implementing-partner and national-manager enum values to user_role.
  applyNewUserRoles()
    .then(() => log("new user roles migration complete", "db"))
    .catch((err) => log(`new user roles warning: ${err?.message ?? err}`, "db"));
  // Cold chain equipment inventory table (migration 020)
  import("./db").then(({ db }) =>
    applyColdChainEquipment(db as any)
      .then(() => log("cold chain equipment table ensured", "db"))
      .catch((err) => log(`cold chain equipment migration warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`cold chain migration db import failed: ${err?.message ?? err}`, "db"));
  // Normalize stock vaccine names (migration 021)
  import("./db").then(({ db }) =>
    applyStockNormalization(db as any)
      .then(() => log("stock transaction vaccine names normalized", "db"))
      .catch((err) => log(`stock normalization migration warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`stock normalization migration db import failed: ${err?.message ?? err}`, "db"));
  // Research hub tables (migration 022)
  import("./db").then(({ db }) =>
    applyResearchHubSchema(db as any)
      .then(() => log("research hub tables and seed data ensured", "db"))
      .catch((err) => log(`research hub migration warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`research hub migration db import failed: ${err?.message ?? err}`, "db"));
  // Safe geometry and schema fixes (migration 023)
  import("./db").then(({ db }) =>
    applySafeGeometryFixes(db as any)
      .then(() => log("geometry schema fixes applied", "db"))
      .catch((err) => log(`geometry fixes warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`geometry fixes db import failed: ${err?.message ?? err}`, "db"));
  // Settlements GIS and microplanning upgrade (migration 024)
  import("./db").then(({ db }) =>
    applySettlementsGisMigration(db as any)
      .then(() => log("settlements GIS migration complete", "db"))
      .catch((err) => log(`settlements GIS migration warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`settlements GIS db import failed: ${err?.message ?? err}`, "db"));

  // Polygon planning metadata upgrade (migration 026)
  import("./db").then(({ db }) =>
    applyPolygonPlanningMigration(db as any)
      .then(() => log("polygon planning metadata migration complete", "db"))
      .catch((err) => log(`polygon planning metadata migration warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`polygon planning metadata db import failed: ${err?.message ?? err}`, "db"));

  // Versioned polygon lifecycle, approval, and impact metadata (migration 028)
  import("./db").then(({ db }) =>
    applyPolygonLifecycleMigration(db as any)
      .then(() => log("polygon lifecycle migration complete", "db"))
      .catch((err) => log(`polygon lifecycle migration warning: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`polygon lifecycle migration db import failed: ${err?.message ?? err}`, "db"));
  // Identity-backed permission and version-control setup must run in order.
  // Snapshot UPSERTs preserve explicit IDs, so realign sequences before these
  // startup inserts and permission merges touch user_roles/user_permissions.
  import("./db").then(async ({ db }) => {
    await applyMicroplanVersionControlMigration(db as any);
    await realignIdentitySequences(db as any);
    await upsertPolygonPermissionsForAllTenants(db as any);
    await upsertMicroplanVersionPermissionsForAllTenants(db as any);
    await applySupervisionTemplatesSeed();
    await applyRiskAssessmentSchema(db as any);
    await applyRiskPermissionsAndSeed(db as any);
    await applyRiskDirectEntrySchema(db as any);
    await applyCleanupUppercaseFacilities(db as any);
    log("identity sequences, templates, and all-tenant lifecycle permissions ready", "db");
  }).catch((err) => log("identity sequence and lifecycle permission warning: " + String(err?.message ?? err), "db"));
  // VGIE recommendation and alert rules for all tenants (migration 025)
  seedVgieRules()
    .then(() => log("VGIE recommendation and alert rules upserted", "db"))
    .catch((err) => log(`VGIE rules seed warning: ${err?.message ?? err}`, "db"));
  // Catalogue tables and WHO default vaccines (migration 020)
  runCatalogueMigration()
    .then(() => log("catalogue tables and default vaccine seed complete", "db"))
    .catch((err) => log(`catalogue migration warning: ${err?.message ?? err}`, "db"));
  // Stock ledger columns upgrade (migration 027)
  import("./db").then(({ db }) =>
    import("./migrations/027-stock-ledger-columns").then(({ applyStockLedgerColumnsMigration }) =>
      applyStockLedgerColumnsMigration(db as any)
        .then(() => log("stock ledger columns migration complete", "db"))
        .catch((err) => log(`stock ledger columns migration warning: ${err?.message ?? err}`, "db"))
    ).catch((err) => log(`stock ledger migration import failed: ${err?.message ?? err}`, "db"))
  ).catch((err) => log(`stock ledger db import failed: ${err?.message ?? err}`, "db"));

  // Population geo-ID backfill (one-time, idempotent): fills in null districtId/provinceId
  // on population_data records that have a villageId or facilityId but are missing geo scope.
  import("./db").then(async ({ pool }) => {
    try {
      // Fast check: only run backfill if any records actually lack geo scope or linkage
      const checkRes = await (pool as any).query(`
        SELECT 1 FROM population_data
        WHERE (district_id IS NULL OR province_id IS NULL)
           OR (village_id IS NULL AND metadata IS NOT NULL)
           OR (facility_id IS NULL AND metadata IS NOT NULL)
        LIMIT 1
      `);
      if (!checkRes?.rows?.length) {
        log("population geo-ID backfill skipped (all records up-to-date)", "db");
        return;
      }

      // Backfill from villages
      await (pool as any).query(`
        UPDATE population_data pd
        SET
          district_id = v.district_id,
          province_id = d.province_id
        FROM villages v
        JOIN districts d ON d.id = v.district_id
        WHERE pd.village_id = v.id
          AND pd.tenant_id = v.tenant_id
          AND (pd.district_id IS NULL OR pd.province_id IS NULL)
      `);
      // Backfill from facilities
      await (pool as any).query(`
        UPDATE population_data pd
        SET
          district_id = COALESCE(pd.district_id, f.district_id),
          province_id = COALESCE(pd.province_id, d.province_id)
        FROM facilities f
        JOIN districts d ON d.id = f.district_id
        WHERE pd.facility_id = f.id
          AND pd.tenant_id = f.tenant_id
          AND (pd.district_id IS NULL OR pd.province_id IS NULL)
      `);
      // Backfill older WorldPop/import rows that carried names/codes in metadata
      // but missed the durable village_id/facility_id links needed by tables/maps.
      await (pool as any).query(`
        UPDATE population_data pd
        SET
          village_id = v.id,
          facility_id = COALESCE(pd.facility_id, v.assigned_facility_id),
          district_id = COALESCE(pd.district_id, v.district_id),
          province_id = COALESCE(pd.province_id, d.province_id)
        FROM villages v
        JOIN districts d ON d.id = v.district_id AND d.tenant_id = v.tenant_id
        WHERE pd.tenant_id = v.tenant_id
          AND pd.village_id IS NULL
          AND pd.metadata IS NOT NULL
          AND (
            (
              COALESCE(BTRIM(pd.metadata->>'villageCode'), '') <> ''
              AND LOWER(v.code) = LOWER(BTRIM(pd.metadata->>'villageCode'))
            )
            OR (
              COALESCE(BTRIM(COALESCE(pd.metadata->>'communityName', pd.metadata->>'villageName', pd.metadata->>'catchmentName')), '') <> ''
              AND LOWER(v.name) = LOWER(BTRIM(COALESCE(pd.metadata->>'communityName', pd.metadata->>'villageName', pd.metadata->>'catchmentName')))
            )
          )
      `);
      await (pool as any).query(`
        UPDATE population_data pd
        SET
          facility_id = f.id,
          district_id = COALESCE(pd.district_id, f.district_id),
          province_id = COALESCE(pd.province_id, d.province_id)
        FROM facilities f
        JOIN districts d ON d.id = f.district_id AND d.tenant_id = f.tenant_id
        WHERE pd.tenant_id = f.tenant_id
          AND pd.facility_id IS NULL
          AND pd.metadata IS NOT NULL
          AND (
            (
              COALESCE(BTRIM(pd.metadata->>'facilityHmisCode'), '') <> ''
              AND LOWER(f.hmis_code) = LOWER(BTRIM(pd.metadata->>'facilityHmisCode'))
            )
            OR (
              COALESCE(BTRIM(COALESCE(pd.metadata->>'facilityName', pd.metadata->>'healthFacilityName', pd.metadata->>'hfName')), '') <> ''
              AND LOWER(f.name) = LOWER(BTRIM(COALESCE(pd.metadata->>'facilityName', pd.metadata->>'healthFacilityName', pd.metadata->>'hfName')))
            )
          )
      `);
      await (pool as any).query(`
        WITH latest AS (
          SELECT DISTINCT ON (tenant_id, village_id)
            tenant_id,
            village_id,
            total_population,
            under_5_population,
            source
          FROM population_data
          WHERE village_id IS NOT NULL
          ORDER BY tenant_id, village_id, year DESC, updated_at DESC NULLS LAST, id DESC
        )
        UPDATE villages v
        SET
          total_catchment_population = latest.total_population,
          under5_population = COALESCE(latest.under_5_population, v.under5_population),
          gridded_population = CASE WHEN latest.source = 'worldpop' THEN latest.total_population ELSE v.gridded_population END,
          population_source_label = CASE WHEN latest.source = 'worldpop' THEN 'WorldPop' ELSE v.population_source_label END,
          updated_at = NOW()
        FROM latest
        WHERE v.tenant_id = latest.tenant_id
          AND v.id = latest.village_id
      `);
      await (pool as any).query(`
        WITH agg AS (
          SELECT
            tenant_id,
            assigned_facility_id AS facility_id,
            COALESCE(SUM(COALESCE(gridded_population, total_catchment_population, 0)), 0)::int AS total
          FROM villages
          WHERE assigned_facility_id IS NOT NULL
          GROUP BY tenant_id, assigned_facility_id
        )
        UPDATE facilities f
        SET
          catchment_grid_population = agg.total,
          updated_at = NOW()
        FROM agg
        WHERE f.tenant_id = agg.tenant_id
          AND f.id = agg.facility_id
      `);
      log("population geo-ID backfill complete", "db");
    } catch (err: any) {
      log(`population geo-ID backfill warning: ${err?.message ?? err}`, "db");
    }
  }).catch((err) => log(`population geo-ID backfill db import failed: ${err?.message ?? err}`, "db"));
  const autoUpsertEnabled = process.env.ENABLE_AUTO_UPSERT === "1";

  if (autoUpsertEnabled) {
    // Auto-upsert database snapshot from scratch/local_database_all.jsonl.gz when
    // explicitly enabled. Production deploys should use npm run db:migrate plus
    // the controlled upsert script so bulk imports do not slow live requests.
    import("../scripts/upsert-entire-database").then(({ upsertEntireDatabase }) => {
      upsertEntireDatabase()
        .then(async () => {
          const { db } = await import("./db");
          await realignIdentitySequences(db as any);
          await upsertPolygonPermissionsForAllTenants(db as any);
          await upsertMicroplanVersionPermissionsForAllTenants(db as any);
          log("auto-upsert complete; sequences and all-tenant permissions refreshed", "db");
        })
        .catch((err) => log(`auto-upsert warning: ${err?.message ?? err}`, "db"));
    }).catch((err) => log(`auto-upsert import failed: ${err?.message ?? err}`, "db"));
  } else {
    log("auto-upsert skipped (set ENABLE_AUTO_UPSERT=1 for controlled data import)", "db");
  }
  }
  setupRealtime(httpServer, sessionMiddleware);
  if (skipBackgroundJobs) {
    log("Background jobs disabled by SKIP_BACKGROUND_JOBS", "db");
  } else {
  startPopulationRefreshScheduler();
  startSessionArchiveScheduler();
  startStockAlertDigestScheduler();
  startSupervisionDigestScheduler();
  // Use the policy-aware microplanApprovalCron (respects allowMicroplanAutoApproval).
  // Removed duplicate startApprovalScheduler() call that conflicted on microplan status transitions.
  startMicroplanApprovalCron();
  // Initialize the UCE worker only when Redis is explicitly configured.
  if (process.env.REDIS_URL?.trim()) {
    import("./services/uce/workers").catch((err) => log(`Failed to load UCE worker: ${err}`));
  } else {
    log("REDIS_URL not configured: UCE queue worker disabled", "uce");
  }
  // Auto-run the demo operational seed on startup. Idempotent: every step
  // skips/upserts so subsequent boots are a no-op once data is in place.
  // Runs in the background so a slow seed never blocks the HTTP listener.
  //
  // Gating: by default the demo seed only runs in non-production environments
  // so real tenants on a deployed instance never get synthetic clients,
  // vaccinations, or imported coverage rows mixed into their data. To opt in
  // on production (e.g. a preview/staging deploy that should look populated),
  // set ENABLE_DEMO_SEED=1. To force-disable in dev, set SKIP_DEMO_SEED=1.
  const isProduction = process.env.NODE_ENV === "production";
  const demoSeedEnabled =
    process.env.SKIP_DEMO_SEED !== "1" &&
    (!isProduction || process.env.ENABLE_DEMO_SEED === "1");
  if (demoSeedEnabled) {
    seedDemoOperational()
      .then(() => log("demo operational seed complete", "seed"))
      .catch((err) => log(`demo operational seed failed: ${err?.message ?? err}`, "seed"));
  } else {
    log(
      `demo operational seed skipped (NODE_ENV=${process.env.NODE_ENV ?? "unset"}, set ENABLE_DEMO_SEED=1 to opt in)`,
      "seed",
    );
  }
  }
  // ─── Global Error Handler ─────────────────────────────────────────────────
  // SECURITY: Never expose raw internal/database errors to users in production.
  // Internal errors (DB auth failures, connection resets, OOM, etc.) are
  // replaced with a generic message. 4xx errors pass through as they are
  // intentional client-facing messages.
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    // Always log the real error server-side for debugging/ops
    if (status >= 500) {
      console.error("[Server Error]", err);
    }
    if (res.headersSent) return; // Guard against double-send
    if (status >= 500) {
      // In production, NEVER leak internal error details to the client
      const safeMessage =
        process.env.NODE_ENV === "production" || isInternalError(err)
          ? "An unexpected error occurred. Please try again later."
          : (err.message || "Internal Server Error");
      res.status(status).json({ message: safeMessage });
    } else {
      // 4xx errors are intentional client-facing messages — safe to forward
      res.status(status).json({ message: err.message || "Bad Request" });
    }
  });
  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  const isBuiltServer =
    /[\\/]dist[\\/]index\.cjs$/i.test(process.argv[1] || "") ||
    (typeof __filename !== "undefined" && /[\\/]dist[\\/]index\.cjs$/i.test(__filename)) ||
    (typeof __dirname !== "undefined" && fs.existsSync(path.resolve(__dirname, "public", "index.html")));
  if (process.env.NODE_ENV === "production" || isBuiltServer) {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }
  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const portVal = process.env.PORT || "5000";
  const port = /^\d+$/.test(portVal) ? parseInt(portVal, 10) : portVal;
  if (typeof port === "number") {
    // Removed reusePort as it is a POSIX-specific flag that throws ENOTSUP on Windows.
    httpServer.listen(
      {
        port,
      },
      () => {
        log(`serving on port ${port}`);
      },
    );
  } else {
    // Listen on Unix socket or Windows named pipe path (common in Passenger / IIS setups)
    httpServer.listen(port, () => {
      log(`serving on socket/pipe ${port}`);
    });
  }

  // ─── Graceful Shutdown ───────────────────────────────────────────────────
  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`received ${signal}, starting graceful shutdown`, "server");
    const forceExitTimer = setTimeout(() => {
      console.error("[server] graceful shutdown timed out; forcing exit");
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref();
    try {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      await closeRealtime().catch(() => {});
      const { pool } = await import("./db");
      await pool.end().catch(() => {});
      log("graceful shutdown complete", "server");
      process.exit(0);
    } catch (err) {
      console.error("[server] error during graceful shutdown:", err);
      process.exit(1);
    }
  };
  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
})();
