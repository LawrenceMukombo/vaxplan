/**
 * Zero-Dose & Missed Communities Intelligence Engine
 *
 * Implements WHO MLM Module 13 (§3.5.4) Hard-to-Reach Population Taxonomy,
 * Composite Vulnerability & Priority Scoring (0-100), and Automated Micro-Intervention Recommendations.
 */

export type HtrPopulationCategory =
  | "all"
  | "remote_rural"
  | "urban_slum"
  | "nomadic_pastoralist"
  | "cross_border"
  | "migrant_displaced"
  | "peri_urban_undocumented"
  | "hesitant_refusal"
  | "boundary_gap";

export const HTR_TAXONOMY_LABELS: Record<HtrPopulationCategory, string> = {
  all: "All Hard-to-Reach & Missed Categories",
  remote_rural: "Remote / Geographically Isolated",
  urban_slum: "Urban Slums / Informal Settlements",
  nomadic_pastoralist: "Nomadic / Pastoralist / Seasonal",
  cross_border: "Cross-Border / Transit Populations",
  migrant_displaced: "Migrants / IDPs / Refugees",
  peri_urban_undocumented: "Peri-Urban / Undocumented Settlers",
  hesitant_refusal: "Vaccine-Hesitant / Refusal Clusters",
  boundary_gap: "Boundary Gap / 'No Man's Land'",
};

export interface VulnerabilityAssessment {
  priorityIndex: number; // 0-100 (higher = more urgent)
  estimatedCoveragePct: number; // 0-100 for TrafficLightBadge
  tier: "critical" | "high" | "moderate";
  inferredCategory: Exclude<HtrPopulationCategory, "all">;
  recommendedIntervention: string;
  deliveryModality: "Mobile Outreach Surge" | "Extended-Hours Urban Fixed Post" | "Cross-Border Sync Team" | "Community Dialogue & CHW Tracking" | "Routine Outreach Intensification";
}

export function inferHtrCategory(input: {
  villageName: string;
  isHardToReach?: boolean;
  distanceKm?: number;
  unservedPct?: number;
  grid3Evidence?: number;
}): Exclude<HtrPopulationCategory, "all"> {
  const name = (input.villageName || "").toLowerCase();
  if (/(border|custom|bridge|crossing|frontier)/.test(name)) return "cross_border";
  if (/(camp|idp|refugee|transit|migrant|displaced)/.test(name)) return "migrant_displaced";
  if (/(slum|compound|market|shanty|informal|kanyama|chawama|township)/.test(name)) return "urban_slum";
  if (/(nomad|cattle|pastor|kraal|seasonal|fishing|island)/.test(name)) return "nomadic_pastoralist";
  if (/(peri|new|extension|squatter|site)/.test(name)) return "peri_urban_undocumented";
  if ((input.grid3Evidence ?? 0) > 0.5 && (input.distanceKm ?? 0) > 8) return "boundary_gap";
  if (input.isHardToReach || (input.distanceKm ?? 0) >= 10) return "remote_rural";
  return (input.unservedPct ?? 0) >= 35 ? "hesitant_refusal" : "remote_rural";
}

export function assessCommunityVulnerability(input: {
  villageName: string;
  missedCount: number;
  denominator: number;
  isHardToReach?: boolean;
  distanceKm?: number;
  grid3Evidence?: number;
}): VulnerabilityAssessment {
  const denom = Math.max(1, input.denominator || 1);
  const missed = Math.max(0, input.missedCount || 0);
  const missedPct = Math.min(100, (missed / denom) * 100);
  const estimatedCoveragePct = Number(Math.max(0, 100 - missedPct).toFixed(1));

  // Weighted composite vulnerability index (0..100)
  const burdenScore = Math.min(40, (missed / 50) * 40);
  const deficitScore = Math.min(30, (missedPct / 50) * 30);
  const htrScore = input.isHardToReach ? 15 : 0;
  const distScore = Math.min(10, ((input.distanceKm ?? (input.isHardToReach ? 12 : 3)) / 20) * 10);
  const gridScore = Math.min(5, (input.grid3Evidence ?? 0) * 5);

  const priorityIndex = Math.min(100, Math.round(burdenScore + deficitScore + htrScore + distScore + gridScore));
  const tier: VulnerabilityAssessment["tier"] =
    priorityIndex >= 70 ? "critical" : priorityIndex >= 45 ? "high" : "moderate";

  const inferredCategory = inferHtrCategory({
    villageName: input.villageName,
    isHardToReach: input.isHardToReach,
    distanceKm: input.distanceKm,
    unservedPct: missedPct,
    grid3Evidence: input.grid3Evidence,
  });

  let deliveryModality: VulnerabilityAssessment["deliveryModality"] = "Routine Outreach Intensification";
  let recommendedIntervention = "Schedule bi-weekly outreach session with CHW defaulter line-list verification.";

  if (inferredCategory === "urban_slum" || inferredCategory === "peri_urban_undocumented") {
    deliveryModality = "Extended-Hours Urban Fixed Post";
    recommendedIntervention = "Deploy evening/weekend transit & market posts plus door-to-door CHW registration.";
  } else if (inferredCategory === "cross_border" || inferredCategory === "migrant_displaced") {
    deliveryModality = "Cross-Border Sync Team";
    recommendedIntervention = "Establish transit vaccination post at border/entry points & synchronize with neighboring district.";
  } else if (inferredCategory === "nomadic_pastoralist" || inferredCategory === "remote_rural" || inferredCategory === "boundary_gap") {
    deliveryModality = "Mobile Outreach Surge";
    recommendedIntervention = "Deploy 4×4 / boat mobile outreach team with cold-box & conduct 20-HH RCM post-sweep.";
  } else if (inferredCategory === "hesitant_refusal") {
    deliveryModality = "Community Dialogue & CHW Tracking";
    recommendedIntervention = "Convene religious/traditional leaders for pre-session dialogue paired with female CHW follow-up.";
  }

  return {
    priorityIndex,
    estimatedCoveragePct,
    tier,
    inferredCategory,
    recommendedIntervention,
    deliveryModality,
  };
}
