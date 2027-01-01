import { pool } from "../db";
import {
  evaluateSeasonalAccessibility,
  type TransportMode,
  type TerrainBarrier,
} from "@shared/seasonalAccessibility";

export interface UnservedVillagePoint {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  population: number;
  zeroDoseEstimate: number;
  distanceToNearestFacilityKm: number;
}

export interface OptimalOutreachSite {
  rank: number;
  latitude: number;
  longitude: number;
  anchorVillageName: string;
  coveredVillageCount: number;
  coveredVillageIds: number[];
  estimatedTargetPopulation: number;
  estimatedZeroDose: number;
  avgAccessDistanceKm: number;
  maxAccessDistanceKm: number;
  recommendedStrategy: "outreach" | "mobile_htr";
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Pure weighted k-means / location-allocation optimizer for selecting optimal
 * outreach site GPS coordinates to maximize newly covered zero-dose children.
 */
export function optimizeOutreachLocations(
  unservedVillages: UnservedVillagePoint[],
  maxSites = 5,
): OptimalOutreachSite[] {
  if (unservedVillages.length === 0) return [];
  const k = Math.max(1, Math.min(maxSites, unservedVillages.length));

  // Deterministic k-means++ style initialization seeded by highest zero-dose weight
  const sorted = [...unservedVillages].sort(
    (a, b) => b.zeroDoseEstimate - a.zeroDoseEstimate || b.population - a.population || a.id - b.id,
  );
  const centroids: Array<{ lat: number; lng: number }> = [
    { lat: sorted[0].latitude, lng: sorted[0].longitude },
  ];

  while (centroids.length < k) {
    let bestCandidate = sorted[0];
    let bestScore = -1;
    for (const v of sorted) {
      const minDist = Math.min(...centroids.map((c) => haversineKm(v.latitude, v.longitude, c.lat, c.lng)));
      const weight = Math.max(1, v.zeroDoseEstimate * 2 + v.population * 0.05);
      const score = minDist * weight;
      if (score > bestScore) {
        bestScore = score;
        bestCandidate = v;
      }
    }
    centroids.push({ lat: bestCandidate.latitude, lng: bestCandidate.longitude });
  }

  // Run 12 weighted k-means iterations
  let assignments: number[] = new Array(unservedVillages.length).fill(0);
  for (let iter = 0; iter < 12; iter++) {
    assignments = unservedVillages.map((v) => {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let i = 0; i < centroids.length; i++) {
        const d = haversineKm(v.latitude, v.longitude, centroids[i].lat, centroids[i].lng);
        if (d < bestD) {
          bestD = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    });

    for (let i = 0; i < centroids.length; i++) {
      let sumW = 0;
      let sumLat = 0;
      let sumLng = 0;
      for (let j = 0; j < unservedVillages.length; j++) {
        if (assignments[j] !== i) continue;
        const v = unservedVillages[j];
        const w = Math.max(1, v.zeroDoseEstimate * 2 + v.population * 0.05);
        sumW += w;
        sumLat += v.latitude * w;
        sumLng += v.longitude * w;
      }
      if (sumW > 0) {
        centroids[i] = { lat: sumLat / sumW, lng: sumLng / sumW };
      }
    }
  }

  const clusters: OptimalOutreachSite[] = [];
  for (let i = 0; i < centroids.length; i++) {
    const members = unservedVillages.filter((_, idx) => assignments[idx] === i);
    if (members.length === 0) continue;
    const c = centroids[i];
    let nearestMember = members[0];
    let minD = Infinity;
    let totalD = 0;
    let maxD = 0;
    let pop = 0;
    let zd = 0;

    for (const m of members) {
      const d = haversineKm(c.lat, c.lng, m.latitude, m.longitude);
      totalD += d;
      if (d > maxD) maxD = d;
      if (d < minD) {
        minD = d;
        nearestMember = m;
      }
      pop += m.population;
      zd += m.zeroDoseEstimate;
    }

    const avgD = totalD / members.length;
    clusters.push({
      rank: 0,
      latitude: Number(c.lat.toFixed(6)),
      longitude: Number(c.lng.toFixed(6)),
      anchorVillageName: nearestMember.name,
      coveredVillageCount: members.length,
      coveredVillageIds: members.map((m) => m.id),
      estimatedTargetPopulation: Math.round(pop),
      estimatedZeroDose: Math.round(zd),
      avgAccessDistanceKm: Number(avgD.toFixed(2)),
      maxAccessDistanceKm: Number(maxD.toFixed(2)),
      recommendedStrategy: maxD > 10 ? "mobile_htr" : "outreach",
    });
  }

  return clusters
    .sort((a, b) => b.estimatedZeroDose - a.estimatedZeroDose || b.estimatedTargetPopulation - a.estimatedTargetPopulation)
    .map((c, idx) => ({ ...c, rank: idx + 1 }));
}

/**
 * 1-Click Automated Catchment Delineation using PostGIS ST_VoronoiPolygons
 * clipped to the district's admin_boundaries polygon (or facility envelope fallback).
 */
export async function autoDelineateDistrictCatchments(tenantId: string, districtId: number) {
  const result = await pool.query(
    `
    WITH dist_facilities AS (
      SELECT
        id,
        name,
        facility_type,
        ST_SetSRID(ST_MakePoint(longitude::double precision, latitude::double precision), 4326) AS pt
      FROM facilities
      WHERE tenant_id = $1
        AND district_id = $2
        AND latitude IS NOT NULL AND longitude IS NOT NULL
        AND latitude::double precision BETWEEN -90 AND 90
        AND longitude::double precision BETWEEN -180 AND 180
    ),
    clip_boundary AS (
      SELECT COALESCE(
        (
          SELECT ST_Union(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(feat->>'geometry'), 4326)))
          FROM admin_boundaries ab,
               LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(ab.geojson->'features') = 'array' THEN ab.geojson->'features'
                   ELSE '[]'::jsonb
                 END
               ) AS feat
          WHERE ab.tenant_id = $1
            AND ab.is_active = true
            AND ab.admin_level = 2
            AND feat->>'geometry' IS NOT NULL
            AND LOWER(COALESCE(
              feat->'properties'->>'shapeName',
              feat->'properties'->>'ADM2_EN',
              feat->'properties'->>'NAME_2',
              feat->'properties'->>'name',
              ''
            )) = LOWER(COALESCE((SELECT name FROM districts WHERE id = $2 AND tenant_id = $1 LIMIT 1), ''))
        ),
        (SELECT ST_SetSRID(ST_Expand(ST_Extent(pt), 0.12)::geometry, 4326) FROM dist_facilities)
      ) AS geom
    ),
    voronoi_cells AS (
      SELECT (ST_Dump(ST_VoronoiPolygons(ST_Collect(pt), 0.0, (SELECT geom FROM clip_boundary)))).geom AS cell
      FROM dist_facilities
    ),
    matched AS (
      SELECT
        f.id AS facility_id,
        f.name AS facility_name,
        f.facility_type,
        CASE
          WHEN (SELECT geom FROM clip_boundary) IS NOT NULL
            THEN ST_Intersection(v.cell, (SELECT geom FROM clip_boundary))
          ELSE v.cell
        END AS catchment_geom
      FROM dist_facilities f
      JOIN voronoi_cells v ON ST_Intersects(v.cell, f.pt)
    )
    SELECT
      m.facility_id,
      m.facility_name,
      m.facility_type,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(m.catchment_geom, 0.0004), 5)::jsonb AS geometry,
      ROUND((ST_Area(m.catchment_geom::geography) / 1000000.0)::numeric, 2) AS area_km2,
      (
        SELECT COUNT(*)::int
        FROM villages vil
        WHERE vil.tenant_id = $1
          AND vil.latitude IS NOT NULL AND vil.longitude IS NOT NULL
          AND ST_Intersects(
            m.catchment_geom,
            ST_SetSRID(ST_MakePoint(vil.longitude::double precision, vil.latitude::double precision), 4326)
          )
      ) AS village_count,
      (
        SELECT COALESCE(SUM(COALESCE(vil.gridded_population, 0)), 0)::int
        FROM villages vil
        WHERE vil.tenant_id = $1
          AND vil.latitude IS NOT NULL AND vil.longitude IS NOT NULL
          AND ST_Intersects(
            m.catchment_geom,
            ST_SetSRID(ST_MakePoint(vil.longitude::double precision, vil.latitude::double precision), 4326)
          )
      ) AS estimated_population
    FROM matched m
    WHERE m.catchment_geom IS NOT NULL AND NOT ST_IsEmpty(m.catchment_geom)
    ORDER BY m.facility_name ASC
    `,
    [tenantId, districtId],
  );

  return {
    type: "FeatureCollection" as const,
    districtId,
    generatedAt: new Date().toISOString(),
    features: result.rows.map((row: any) => ({
      type: "Feature" as const,
      geometry: row.geometry,
      properties: {
        facilityId: row.facility_id,
        facilityName: row.facility_name,
        facilityType: row.facility_type,
        areaKm2: Number(row.area_km2) || 0,
        villageCount: Number(row.village_count) || 0,
        estimatedPopulation: Number(row.estimated_population) || 0,
      },
    })),
  };
}

/**
 * Find unserved villages (> minDistanceKm from any facility in the tenant)
 * and compute optimal outreach post placements.
 */
export async function computeDistrictOutreachOptimization(
  tenantId: string,
  districtId: number,
  maxSites = 5,
  minDistanceKm = 5,
) {
  const rows = await pool.query(
    `
    SELECT
      v.id,
      v.name,
      v.latitude::double precision AS lat,
      v.longitude::double precision AS lng,
      COALESCE(v.gridded_population, 120)::int AS population,
      COALESCE(v.is_hard_to_reach, false) AS is_htr,
      (
        SELECT MIN(
          ST_Distance(
            ST_SetSRID(ST_MakePoint(v.longitude::double precision, v.latitude::double precision), 4326)::geography,
            ST_SetSRID(ST_MakePoint(f.longitude::double precision, f.latitude::double precision), 4326)::geography
          ) / 1000.0
        )
        FROM facilities f
        WHERE f.tenant_id = $1
          AND f.latitude IS NOT NULL AND f.longitude IS NOT NULL
      ) AS nearest_km
    FROM villages v
    LEFT JOIN facilities df ON df.id = v.assigned_facility_id
    WHERE v.tenant_id = $1
      AND (v.district_id = $2 OR df.district_id = $2)
      AND v.latitude IS NOT NULL AND v.longitude IS NOT NULL
    `,
    [tenantId, districtId],
  );

  const unserved: UnservedVillagePoint[] = rows.rows
    .filter((r: any) => {
      const nearestKm = r.nearest_km == null ? Infinity : Number(r.nearest_km);
      return nearestKm >= minDistanceKm || r.is_htr === true;
    })
    .map((r: any) => {
      const pop = Number(r.population) || 120;
      const nearestKm = r.nearest_km == null ? minDistanceKm : Number(r.nearest_km);
      return {
        id: Number(r.id),
        name: String(r.name),
        latitude: Number(r.lat),
        longitude: Number(r.lng),
        population: pop,
        zeroDoseEstimate: Math.max(1, Math.round(pop * 0.04 * 0.15)),
        distanceToNearestFacilityKm: Number(nearestKm.toFixed(2)),
      };
    });

  const recommendedSites = optimizeOutreachLocations(unserved, maxSites);
  return {
    districtId,
    minDistanceKm,
    unservedVillageCount: unserved.length,
    totalUnservedZeroDoseEstimate: unserved.reduce((s, u) => s + u.zeroDoseEstimate, 0),
    recommendedSites,
  };
}

/**
 * Evaluate seasonal accessibility across all villages in a district.
 */
export async function evaluateDistrictSeasonalAccessibility(
  tenantId: string,
  districtId: number,
  transportMode: TransportMode = "walking",
  terrainBarrier: TerrainBarrier = "flat",
) {
  const rows = await pool.query(
    `
    SELECT
      v.id,
      v.name,
      COALESCE(v.gridded_population, 0)::int AS population,
      COALESCE(v.distance_to_facility::double precision, 5.0) AS distance_km,
      COALESCE(v.is_hard_to_reach, false) AS is_htr,
      v.insecurity_level
    FROM villages v
    LEFT JOIN facilities f ON f.id = v.assigned_facility_id
    WHERE v.tenant_id = $1 AND (v.district_id = $2 OR f.district_id = $2)
    ORDER BY distance_km DESC
    LIMIT 500
    `,
    [tenantId, districtId],
  );

  const items = rows.rows.map((r: any) => {
    const assessment = evaluateSeasonalAccessibility({
      distanceKm: Number(r.distance_km) || 0,
      transportMode,
      terrainBarrier,
      isHardToReach: Boolean(r.is_htr),
      insecurityLevel: r.insecurity_level,
    });
    return {
      villageId: Number(r.id),
      villageName: String(r.name),
      population: Number(r.population) || 0,
      ...assessment,
    };
  });

  const cutOffCount = items.filter((i) => i.rainyCutOffRisk).length;
  const strategyCounts = {
    fixed: items.filter((i) => i.recommendedStrategy === "fixed").length,
    outreach: items.filter((i) => i.recommendedStrategy === "outreach").length,
    mobile_htr: items.filter((i) => i.recommendedStrategy === "mobile_htr").length,
  };

  return {
    districtId,
    transportMode,
    terrainBarrier,
    totalVillages: items.length,
    rainyCutOffCount: cutOffCount,
    strategyCounts,
    villages: items,
  };
}

/**
 * Generate Mapbox Vector Tile (MVT) binary buffer via PostGIS ST_AsMVT
 * scoped strictly to req.tenantId.
 */
export async function generateMvtTile(
  tenantId: string,
  layer: "villages" | "facilities",
  z: number,
  x: number,
  y: number,
): Promise<Buffer> {
  const query =
    layer === "facilities"
      ? `
        WITH bounds AS (SELECT ST_TileEnvelope($2, $3, $4) AS geom),
        mvtgeom AS (
          SELECT
            f.id,
            f.name,
            f.facility_type,
            f.district_id,
            ST_AsMVTGeom(
              ST_Transform(ST_SetSRID(ST_MakePoint(f.longitude::double precision, f.latitude::double precision), 4326), 3857),
              bounds.geom,
              4096,
              256,
              true
            ) AS geom
          FROM facilities f, bounds
          WHERE f.tenant_id = $1
            AND f.latitude IS NOT NULL AND f.longitude IS NOT NULL
            AND ST_Intersects(
              ST_Transform(ST_SetSRID(ST_MakePoint(f.longitude::double precision, f.latitude::double precision), 4326), 3857),
              bounds.geom
            )
          LIMIT 5000
        )
        SELECT ST_AsMVT(mvtgeom.*, 'facilities', 4096, 'geom') AS mvt FROM mvtgeom
      `
      : `
        WITH bounds AS (SELECT ST_TileEnvelope($2, $3, $4) AS geom),
        mvtgeom AS (
          SELECT
            v.id,
            v.name,
            COALESCE(v.gridded_population, 0)::int AS population,
            COALESCE(v.is_hard_to_reach, false) AS is_hard_to_reach,
            ST_AsMVTGeom(
              ST_Transform(ST_SetSRID(ST_MakePoint(v.longitude::double precision, v.latitude::double precision), 4326), 3857),
              bounds.geom,
              4096,
              256,
              true
            ) AS geom
          FROM villages v, bounds
          WHERE v.tenant_id = $1
            AND v.latitude IS NOT NULL AND v.longitude IS NOT NULL
            AND ST_Intersects(
              ST_Transform(ST_SetSRID(ST_MakePoint(v.longitude::double precision, v.latitude::double precision), 4326), 3857),
              bounds.geom
            )
          LIMIT 10000
        )
        SELECT ST_AsMVT(mvtgeom.*, 'villages', 4096, 'geom') AS mvt FROM mvtgeom
      `;

  const res = await pool.query(query, [tenantId, z, x, y]);
  const buf = res.rows[0]?.mvt;
  return Buffer.isBuffer(buf) ? buf : Buffer.alloc(0);
}

export interface PolygonCollisionPair {
  primaryId: number;
  secondaryId: number;
  overlapAreaKm2: number;
  repaired: boolean;
}

/**
 * Automatic PostGIS Polygon Collision Detector & Non-Destructive Resolver.
 *
 * Scans `gis_polygons` within the tenant for overlapping polygon pairs (using
 * ST_MakeValid + ST_Intersects + ST_Area(ST_Intersection) > 100 m²).
 * When `dryRun` is false, automatically subtracts the overlapping intersection
 * from the newer/lower-priority polygon (secondaryId) using ST_Difference +
 * ST_SimplifyPreserveTopology while strictly preserving every polygon ID and
 * created_at timestamp (no deletes, no overwrites of unrelated records).
 */
export async function detectAndResolvePolygonCollisions(
  tenantId: string,
  options: { dryRun?: boolean; ownerType?: string } = {},
): Promise<{
  dryRun: boolean;
  collisionsFound: number;
  polygonsRepaired: number;
  totalOverlapAreaKm2: number;
  pairs: PolygonCollisionPair[];
}> {
  const dryRun = options.dryRun !== false;
  const ownerFilterSql = options.ownerType ? `AND a.owner_type = $2 AND b.owner_type = $2` : "";
  const params = options.ownerType ? [tenantId, options.ownerType] : [tenantId];

  const overlapRes = await pool.query(
    `
    WITH valid_polys AS (
      SELECT
        id,
        owner_type,
        owner_id,
        created_at,
        ST_MakeValid(
          ST_SetSRID(
            ST_GeomFromGeoJSON(
              CASE
                WHEN (geometry::jsonb ? 'geometry') THEN (geometry::jsonb -> 'geometry')::text
                ELSE geometry::text
              END
            ),
            4326
          )
        ) AS geom
      FROM gis_polygons
      WHERE tenant_id = $1
        AND is_active = true
        AND status = 'active'
        AND geometry IS NOT NULL
    )
    SELECT
      a.id AS primary_id,
      b.id AS secondary_id,
      ROUND((ST_Area(ST_Intersection(a.geom, b.geom)::geography) / 1000000.0)::numeric, 4) AS overlap_km2
    FROM valid_polys a
    JOIN valid_polys b
      ON a.id < b.id
     AND a.owner_type = b.owner_type
     AND a.owner_id IS DISTINCT FROM b.owner_id
     AND ST_Intersects(a.geom, b.geom)
    WHERE ST_Area(ST_Intersection(a.geom, b.geom)::geography) > 100
      ${ownerFilterSql}
    ORDER BY overlap_km2 DESC
    LIMIT 200
    `,
    params,
  );

  const pairs: PolygonCollisionPair[] = [];
  let totalOverlapAreaKm2 = 0;
  let polygonsRepaired = 0;

  for (const row of overlapRes.rows) {
    const primaryId = Number(row.primary_id);
    const secondaryId = Number(row.secondary_id);
    const overlapKm2 = Number(row.overlap_km2) || 0;
    totalOverlapAreaKm2 += overlapKm2;

    let repaired = false;
    if (!dryRun) {
      const fixRes = await pool.query(
        `
        WITH geoms AS (
          SELECT
            (SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(
              CASE WHEN (geometry::jsonb ? 'geometry') THEN (geometry::jsonb -> 'geometry')::text ELSE geometry::text END
            ), 4326)) FROM gis_polygons WHERE id = $1 AND tenant_id = $3) AS g_primary,
            (SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(
              CASE WHEN (geometry::jsonb ? 'geometry') THEN (geometry::jsonb -> 'geometry')::text ELSE geometry::text END
            ), 4326)) FROM gis_polygons WHERE id = $2 AND tenant_id = $3) AS g_secondary
        ),
        diffed AS (
          SELECT ST_SimplifyPreserveTopology(
            ST_CollectionExtract(
              ST_MakeValid(ST_Difference(g_secondary, ST_Buffer(g_primary, 0))),
              3
            ),
            0.0001
          ) AS cleaned_geom
          FROM geoms
          WHERE g_primary IS NOT NULL AND g_secondary IS NOT NULL
        )
        UPDATE gis_polygons
        SET
          geometry = CASE
            WHEN (geometry::jsonb ? 'geometry')
              THEN jsonb_set(geometry::jsonb, '{geometry}', ST_AsGeoJSON((SELECT cleaned_geom FROM diffed), 6)::jsonb)
            ELSE ST_AsGeoJSON((SELECT cleaned_geom FROM diffed), 6)::jsonb
          END,
          updated_at = NOW()
        WHERE id = $2
          AND tenant_id = $3
          AND (SELECT cleaned_geom FROM diffed) IS NOT NULL
          AND NOT ST_IsEmpty((SELECT cleaned_geom FROM diffed))
        RETURNING id
        `,
        [primaryId, secondaryId, tenantId],
      );
      if (fixRes.rows.length > 0) {
        repaired = true;
        polygonsRepaired += 1;
      }
    }

    pairs.push({
      primaryId,
      secondaryId,
      overlapAreaKm2: overlapKm2,
      repaired,
    });
  }

  return {
    dryRun,
    collisionsFound: pairs.length,
    polygonsRepaired,
    totalOverlapAreaKm2: Number(totalOverlapAreaKm2.toFixed(4)),
    pairs,
  };
}
