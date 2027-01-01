import { Router } from "express";
import { z } from "zod";
import { pool } from "../db";
import { safeErrorMessage } from "../errorUtils";
import { isAuthenticated } from "../auth";
import { requireTenant } from "../auth/tenantResolver";
import {
  autoDelineateDistrictCatchments,
  computeDistrictOutreachOptimization,
  evaluateDistrictSeasonalAccessibility,
  generateMvtTile,
  detectAndResolvePolygonCollisions,
} from "../services/gisIntelligenceService";

export const gisRouter = Router();

function setCacheHeaders(res: any, seconds: number) {
  res.setHeader("Cache-Control", `private, max-age=${seconds}, stale-while-revalidate=${seconds * 2}`);
  res.setHeader("Vary", "Cookie, x-tenant-id");
}

const locationIntelQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(0.1).max(200).default(5),
});

// GET /api/gis/location-intelligence
gisRouter.get("/location-intelligence", async (req: any, res) => {
  try {
    const parsed = locationIntelQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: "Valid lat (-90..90), lng (-180..180), and radiusKm (0.1..200) required." });
    }
    const { lat, lng, radiusKm } = parsed.data;

    const tenantId = req.tenantId;
    const radiusMeters = radiusKm * 1000;
    const latDelta = (radiusKm / 111.0) + 0.02;
    const lngDelta = (radiusKm / (111.0 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)))) + 0.02;

    // 1. Nearby Facilities (fast bbox pre-filter avoids full-table geography scans)
    const facQuery = `
      SELECT
        id, name, facility_type AS "facilityType", operational_status AS status, latitude, longitude,
        ST_Distance(
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
          ST_SetSRID(ST_MakePoint(longitude::float, latitude::float), 4326)::geography
        ) as distance_meters
      FROM facilities
      WHERE tenant_id = $3
        AND latitude IS NOT NULL AND longitude IS NOT NULL
        AND latitude::float BETWEEN ($2 - $5) AND ($2 + $5)
        AND longitude::float BETWEEN ($1 - $6) AND ($1 + $6)
        AND ST_DWithin(
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
          ST_SetSRID(ST_MakePoint(longitude::float, latitude::float), 4326)::geography,
          $4
        )
      ORDER BY distance_meters ASC
      LIMIT 10
    `;

    // 2. Nearby Communities/Villages (bbox pre-filter + spatial distance)
    const commQuery = `
      SELECT
        id, name, total_catchment_population AS population, assigned_facility_id, is_hard_to_reach, latitude, longitude,
        ST_Distance(
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
          ST_SetSRID(ST_MakePoint(longitude::float, latitude::float), 4326)::geography
        ) as distance_meters
      FROM villages
      WHERE tenant_id = $3
        AND latitude IS NOT NULL AND longitude IS NOT NULL
        AND latitude::float BETWEEN ($2 - $5) AND ($2 + $5)
        AND longitude::float BETWEEN ($1 - $6) AND ($1 + $6)
        AND ST_DWithin(
          ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
          ST_SetSRID(ST_MakePoint(longitude::float, latitude::float), 4326)::geography,
          $4
        )
      ORDER BY distance_meters ASC
      LIMIT 20
    `;

    // 3. Resolve Admin Boundaries for this point
    const adminQuery = `
      SELECT
        b.admin_level,
        COALESCE(
          feat->'properties'->>'shapeName',
          feat->'properties'->>'name',
          feat->'properties'->>'NAME'
        ) AS name
      FROM admin_boundaries b,
           LATERAL jsonb_array_elements(
             CASE WHEN jsonb_typeof(b.geojson->'features') = 'array' THEN b.geojson->'features' ELSE '[]'::jsonb END
           ) AS feat
      WHERE b.tenant_id = $1
        AND b.is_active = true
        AND feat->>'geometry' IS NOT NULL
        AND ST_Contains(
          ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(feat->>'geometry'), 4326)),
          ST_SetSRID(ST_MakePoint($2, $3), 4326)
        )
    `;

    const [facilitiesRes, communitiesRes, adminRes] = await Promise.all([
      pool.query(facQuery, [lng, lat, tenantId, radiusMeters, latDelta, lngDelta]),
      pool.query(commQuery, [lng, lat, tenantId, radiusMeters, latDelta, lngDelta]),
      pool.query(adminQuery, [tenantId, lng, lat]),
    ]);

    const adminHierarchy: Record<number, string> = {};
    adminRes.rows.forEach(r => {
      adminHierarchy[r.admin_level] = r.name;
    });

    let totalPop = 0;
    let totalU5 = 0;
    let zeroDose = 0;

    const communities = communitiesRes.rows.map(c => {
      const pop = Number(c.population) || 0;
      const u5 = Math.round(pop * 0.17);
      const zd = Math.round(u5 * 0.05);
      totalPop += pop;
      totalU5 += u5;
      zeroDose += zd;
      return {
        ...c,
        under5: u5,
        zeroDose: zd,
        distance_km: (c.distance_meters / 1000).toFixed(2),
      };
    });

    const facilitiesList = facilitiesRes.rows.map(f => ({
      ...f,
      distance_km: (f.distance_meters / 1000).toFixed(2),
    }));

    setCacheHeaders(res, 60);
    res.json({
      success: true,
      data: {
        point: { lat, lng },
        radiusKm,
        adminHierarchy,
        aggregated: {
          totalPopulation: totalPop,
          under5: totalU5,
          zeroDoseEstimates: zeroDose,
        },
        facilities: facilitiesList,
        communities,
      },
    });
  } catch (err: any) {
    console.error("[GIS Intelligence API]", err);
    res.status(500).json({ message: safeErrorMessage(err, "Failed to load GIS intelligence data") });
  }
});

// POST /api/gis/catchments/auto-delineate — 1-click PostGIS Voronoi catchments clipped to district boundary
gisRouter.post("/catchments/auto-delineate", isAuthenticated, requireTenant, async (req: any, res) => {
  try {
    const schema = z.object({ districtId: z.number().int().positive() });
    const { districtId } = schema.parse(req.body);
    const geojson = await autoDelineateDistrictCatchments(req.tenantId, districtId);
    res.json({ success: true, data: geojson });
  } catch (err: any) {
    if (err?.name === "ZodError") return res.status(400).json({ message: "Valid districtId required", errors: err.errors });
    res.status(500).json({ message: safeErrorMessage(err, "Failed to auto-delineate catchments") });
  }
});

// POST /api/gis/outreach/optimize — Zero-dose weighted optimal outreach site placement
gisRouter.post("/outreach/optimize", isAuthenticated, requireTenant, async (req: any, res) => {
  try {
    const schema = z.object({
      districtId: z.number().int().positive(),
      maxSites: z.number().int().min(1).max(25).default(5),
      minDistanceKm: z.number().min(1).max(50).default(5),
    });
    const { districtId, maxSites, minDistanceKm } = schema.parse(req.body);
    const result = await computeDistrictOutreachOptimization(req.tenantId, districtId, maxSites, minDistanceKm);
    res.json({ success: true, data: result });
  } catch (err: any) {
    if (err?.name === "ZodError") return res.status(400).json({ message: "Invalid optimization parameters", errors: err.errors });
    res.status(500).json({ message: safeErrorMessage(err, "Failed to compute optimal outreach placements") });
  }
});

// POST /api/gis/accessibility/seasonal — Multi-modal dry vs. rainy travel-time & cut-off analysis
gisRouter.post("/accessibility/seasonal", isAuthenticated, requireTenant, async (req: any, res) => {
  try {
    const schema = z.object({
      districtId: z.number().int().positive(),
      transportMode: z.enum(["walking", "bicycle", "motorbike", "vehicle_4x4"]).default("walking"),
      terrainBarrier: z.enum(["flat", "hilly", "mountainous", "river_crossing", "floodplain"]).default("flat"),
    });
    const { districtId, transportMode, terrainBarrier } = schema.parse(req.body);
    const result = await evaluateDistrictSeasonalAccessibility(req.tenantId, districtId, transportMode, terrainBarrier);
    res.json({ success: true, data: result });
  } catch (err: any) {
    if (err?.name === "ZodError") return res.status(400).json({ message: "Invalid accessibility parameters", errors: err.errors });
    res.status(500).json({ message: safeErrorMessage(err, "Failed to evaluate seasonal accessibility") });
  }
});

// GET /api/gis/tiles/:layer/:z/:x/:y.mvt — Tenant-scoped PostGIS Mapbox Vector Tiles (60 FPS)
gisRouter.get("/tiles/:layer/:z/:x/:y.mvt", isAuthenticated, requireTenant, async (req: any, res) => {
  try {
    const layer = req.params.layer;
    if (layer !== "villages" && layer !== "facilities") {
      return res.status(400).json({ message: "Unsupported MVT layer (expected villages or facilities)" });
    }
    const z = parseInt(req.params.z, 10);
    const x = parseInt(req.params.x, 10);
    const y = parseInt(req.params.y, 10);
    const maxTile = 1 << z;
    if (isNaN(z) || isNaN(x) || isNaN(y) || z < 0 || z > 20 || x < 0 || y < 0 || x >= maxTile || y >= maxTile) {
      return res.status(400).json({ message: "Invalid tile coordinates" });
    }
    const mvt = await generateMvtTile(req.tenantId, layer, z, x, y);
    res.setHeader("Content-Type", "application/vnd.mapbox-vector-tile");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Vary", "Cookie, x-tenant-id");
    res.status(mvt.length > 0 ? 200 : 204).send(mvt);
  } catch (err: any) {
    res.status(500).json({ message: safeErrorMessage(err, "Failed to generate vector tile") });
  }
});

// POST /api/gis/polygons/auto-resolve-collisions — Detect & automatically repair overlapping polygons
gisRouter.post("/polygons/auto-resolve-collisions", isAuthenticated, requireTenant, async (req: any, res) => {
  try {
    const schema = z.object({
      dryRun: z.boolean().default(true),
      ownerType: z.string().max(60).optional(),
    });
    const { dryRun, ownerType } = schema.parse(req.body || {});
    if (!dryRun) {
      const role = String(req.dbUser?.role || req.user?.dbRole || "").toLowerCase();
      const allowed = Boolean(req.dbUser?.isPlatformAdmin) || ["national_admin", "provincial_coordinator", "district_manager", "gis_specialist", "super_admin", "superadmin"].includes(role);
      if (!allowed) {
        return res.status(403).json({ message: "Forbidden: insufficient role to auto-repair tenant polygons" });
      }
    }
    const result = await detectAndResolvePolygonCollisions(req.tenantId, { dryRun, ownerType });
    res.json({ success: true, data: result });
  } catch (err: any) {
    if (err?.name === "ZodError") return res.status(400).json({ message: "Invalid collision repair parameters", errors: err.errors });
    res.status(500).json({ message: safeErrorMessage(err, "Failed to evaluate or resolve polygon collisions") });
  }
});

export default gisRouter;
