/**
 * Offline-capable WHO / AccessMod-style Seasonal Travel-Time & Accessibility Engine
 * + WHO LQAS (Lot Quality Assurance Sampling) Statistical Decision Rules.
 *
 * Pure TypeScript with zero external dependencies — runs identically on the
 * Node.js backend and 100% offline in the React/PWA/Android/Electron client.
 */

export type TransportMode = "walking" | "bicycle" | "motorbike" | "vehicle_4x4";
export type TerrainBarrier = "flat" | "hilly" | "mountainous" | "river_crossing" | "floodplain";
export type WhoDeliveryStrategy = "fixed" | "outreach" | "mobile_htr";

export interface AccessibilityInput {
  distanceKm: number;
  transportMode?: TransportMode;
  terrainBarrier?: TerrainBarrier;
  isHardToReach?: boolean;
  insecurityLevel?: "low" | "moderate" | "high" | string | null;
}

export interface SeasonalAccessibilityResult {
  distanceKm: number;
  transportMode: TransportMode;
  terrainBarrier: TerrainBarrier;
  drySeasonMinutes: number;
  rainySeasonMinutes: number;
  rainyCutOffRisk: boolean;
  recommendedStrategy: WhoDeliveryStrategy;
  rationale: string;
}

const BASE_SPEED_KMH: Record<TransportMode, number> = {
  walking: 4.0,
  bicycle: 10.0,
  motorbike: 25.0,
  vehicle_4x4: 35.0,
};

const DRY_TERRAIN_MULTIPLIER: Record<TerrainBarrier, number> = {
  flat: 1.0,
  hilly: 1.25,
  mountainous: 1.6,
  river_crossing: 1.35,
  floodplain: 1.15,
};

const RAINY_IMPEDANCE_MULTIPLIER: Record<TerrainBarrier, number> = {
  flat: 1.35,
  hilly: 1.75,
  mountainous: 2.3,
  river_crossing: 2.6,
  floodplain: 2.8,
};

/**
 * Compute dry-season and rainy-season travel times (minutes), rainy-season
 * cut-off risk, and WHO RED delivery strategy classification.
 */
export function evaluateSeasonalAccessibility(input: AccessibilityInput): SeasonalAccessibilityResult {
  const distanceKm = Math.max(0, Number(input.distanceKm) || 0);
  const transportMode: TransportMode = input.transportMode ?? "walking";
  const terrainBarrier: TerrainBarrier = input.terrainBarrier ?? "flat";
  const speed = BASE_SPEED_KMH[transportMode] ?? 4.0;

  // Circuitous rural path factor (1.25x straight-line geodesic distance)
  const effectivePathKm = distanceKm * 1.25;
  const dryHours = (effectivePathKm / speed) * (DRY_TERRAIN_MULTIPLIER[terrainBarrier] ?? 1.0);
  const rainyHours = dryHours * (RAINY_IMPEDANCE_MULTIPLIER[terrainBarrier] ?? 1.5);

  const drySeasonMinutes = Math.round(dryHours * 60);
  const rainySeasonMinutes = Math.round(rainyHours * 60);

  const highInsecurity = String(input.insecurityLevel || "").toLowerCase() === "high";
  const rainyCutOffRisk =
    rainySeasonMinutes >= 150 ||
    ((terrainBarrier === "river_crossing" || terrainBarrier === "floodplain") && distanceKm >= 5);

  let recommendedStrategy: WhoDeliveryStrategy = "fixed";
  let rationale = "Within 5 km and <60 min dry-season travel time (WHO Fixed Site).";

  if (input.isHardToReach || highInsecurity || distanceKm > 15 || drySeasonMinutes > 120 || rainyCutOffRisk) {
    recommendedStrategy = "mobile_htr";
    rationale = highInsecurity
      ? "High insecurity / access barrier — requires Mobile/HTR or security-window campaign."
      : rainyCutOffRisk
        ? `Rainy-season travel (${rainySeasonMinutes} min) or seasonal barrier risks cut-off — pre-position Mobile/HTR.`
        : `Distance (${distanceKm.toFixed(1)} km) or travel time (${drySeasonMinutes} min) exceeds Outreach threshold.`;
  } else if (distanceKm > 5 || drySeasonMinutes > 60) {
    recommendedStrategy = "outreach";
    rationale = `5–15 km (${distanceKm.toFixed(1)} km, ${drySeasonMinutes} min dry / ${rainySeasonMinutes} min rainy) — WHO Outreach Site.`;
  }

  return {
    distanceKm: Number(distanceKm.toFixed(2)),
    transportMode,
    terrainBarrier,
    drySeasonMinutes,
    rainySeasonMinutes,
    rainyCutOffRisk,
    recommendedStrategy,
    rationale,
  };
}

/**
 * Evaluate WHO LQAS (Lot Quality Assurance Sampling) lot pass/fail decision rule.
 * Standard WHO SIA LQAS (n=60 across 6 clusters of 10):
 * - <= 3 unvaccinated (at 90% threshold): PASS
 * - 4–8 unvaccinated: INTERMEDIATE (re-verify / targeted mop-up)
 * - >= 9 unvaccinated: FAIL (mandatory mop-up)
 * Supports custom sample size and max-unvaccinated threshold.
 */
export function evaluateWhoLqasLot(params: {
  childrenSampled: number;
  childrenVaccinated: number;
  decisionThresholdMaxUnvaccinated?: number;
}): {
  childrenUnvaccinated: number;
  coveragePercent: number;
  passStatus: "pass" | "intermediate" | "fail";
  mopUpRequired: boolean;
} {
  const sampled = Math.max(1, Math.floor(params.childrenSampled));
  const vaccinated = Math.max(0, Math.min(sampled, Math.floor(params.childrenVaccinated)));
  const unvaccinated = sampled - vaccinated;
  const threshold = params.decisionThresholdMaxUnvaccinated ?? 3;
  const coveragePercent = Number(((vaccinated / sampled) * 100).toFixed(2));

  let passStatus: "pass" | "intermediate" | "fail" = "pass";
  if (unvaccinated <= threshold) {
    passStatus = "pass";
  } else if (unvaccinated <= threshold * 2 + 2) {
    passStatus = "intermediate";
  } else {
    passStatus = "fail";
  }

  return {
    childrenUnvaccinated: unvaccinated,
    coveragePercent,
    passStatus,
    mopUpRequired: passStatus !== "pass",
  };
}
