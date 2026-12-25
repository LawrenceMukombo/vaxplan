/**
 * AI Stock Predictor Service
 *
 * Integrates database entities (facilities, cold chain inventory, session plans, and vaccinations)
 * with the mathematical AI logistics forecasting engine in `@shared/aiStockPredictor`.
 */
import { db } from "../db";
import { sql as dsql } from "drizzle-orm";
import {
  predictVaccineStockLogistics,
  WHO_PQS_ANTIGEN_SPECS,
  type StockoutRiskAnalysis,
  type FacilityColdChainAsset,
  type HistoricalConsumptionPoint,
  type PlannedOutreachEvent,
} from "@shared/aiStockPredictor";

export interface FacilityStockForecastReport {
  facilityId: number;
  facilityName: string;
  facilityCode?: string;
  generatedAt: string;
  refrigerator: FacilityColdChainAsset;
  antigens: StockoutRiskAnalysis[];
  overallRisk: "critical" | "high" | "medium" | "low" | "optimal";
  totalColdSpaceUsedLiters: number;
  refrigeratorCapacityLiters: number;
  capacityUtilizationPercent: number;
  activeOutreachCampaignsCount: number;
}

export async function getPredictiveStockForecast(
  tenantId: string,
  facilityId: number,
  options?: { antigen?: string; daysAhead?: number },
): Promise<FacilityStockForecastReport | null> {
  const daysAhead = options?.daysAhead ?? 60;

  // 1. Fetch Facility Details
  const facilityRows = await db.execute(dsql`
    SELECT id, name, code, hmis_code, is_active
    FROM facilities
    WHERE id = ${facilityId} AND tenant_id = ${tenantId}
    LIMIT 1
  `);
  const facility = (facilityRows as any).rows?.[0];
  if (!facility) return null;

  // 2. Fetch Active Cold Chain Equipment (Refrigerator)
  const coldChainRows = await db.execute(dsql`
    SELECT id, model, brand, net_storage_capacity_liters, capacity_liters, condition, last_temperature_check
    FROM cold_chain_equipment
    WHERE facility_id = ${facilityId} AND is_active = true
    ORDER BY COALESCE(net_storage_capacity_liters::float, capacity_liters::float, 0) DESC
    LIMIT 1
  `);
  const cce = (coldChainRows as any).rows?.[0];

  const netVol = parseFloat(cce?.net_storage_capacity_liters || cce?.capacity_liters || "120");
  const refrigerator: FacilityColdChainAsset = {
    id: cce?.id ?? 0,
    model: cce?.model || cce?.brand || "WHO PQS Dometic TCW 2000 AC/Solar",
    netVaccineStorageLiters: !isNaN(netVol) && netVol > 0 ? netVol : 120,
    grossVolumeLiters: (!isNaN(netVol) && netVol > 0 ? netVol : 120) * 1.3,
    temperatureOk: cce?.condition !== "non_functional" && cce?.condition !== "condemned",
  };

  // 3. Fetch Upcoming Planned Outreach Campaigns for this Facility
  const sessionRows = await db.execute(dsql`
    SELECT id, name, session_date, session_type, target_population, target_antigens
    FROM session_plans
    WHERE facility_id = ${facilityId}
      AND tenant_id = ${tenantId}
      AND status NOT IN ('completed', 'cancelled')
      AND (session_date >= CURRENT_DATE OR session_date IS NULL)
    ORDER BY session_date ASC
    LIMIT 20
  `);

  const upcomingCampaigns: PlannedOutreachEvent[] = ((sessionRows as any).rows ?? []).map((s: any, idx: number) => {
    let dateStr = s.session_date ? new Date(s.session_date).toISOString().slice(0, 10) : "";
    if (!dateStr) {
      const fallback = new Date();
      fallback.setDate(fallback.getDate() + 10 + (idx * 14));
      dateStr = fallback.toISOString().slice(0, 10);
    }
    return {
      id: s.id,
      name: s.name || `Outreach Session #${s.id}`,
      scheduledDate: dateStr,
      targetChildren: Number(s.target_population) || 45,
      antigensTargeted: Array.isArray(s.target_antigens) ? s.target_antigens : ["BCG", "PENTA", "MR", "OPV"],
    };
  });

  // 4. Fetch Recent Historical Vaccinations / Daily Burn
  const vaccinationRows = await db.execute(dsql`
    SELECT
      administered_date::date AS day_date,
      vaccine_name,
      COUNT(*)::int AS doses
    FROM client_vaccinations
    WHERE facility_id = ${facilityId}
      AND tenant_id = ${tenantId}
      AND administered_date >= CURRENT_DATE - INTERVAL '60 days'
    GROUP BY administered_date::date, vaccine_name
    ORDER BY day_date ASC
  `);

  const vaccHistory = (vaccinationRows as any).rows ?? [];

  // Query actual latest stock balances per antigen from stock_transactions for this facility & tenant
  const stockBalanceRows = await db.execute(dsql`
    SELECT DISTINCT ON (st.product_id)
      st.product_id,
      COALESCE(cv.name, cv.code, '') AS product_name,
      st.balance_after
    FROM stock_transactions st
    LEFT JOIN catalogue_vaccines cv ON cv.id = st.product_id
    WHERE st.tenant_id = ${tenantId}
      AND st.facility_id = ${facilityId}
    ORDER BY st.product_id, st.transaction_date DESC, st.id DESC
  `);
  const latestBalances = ((stockBalanceRows as any).rows ?? []) as Array<{
    product_id: number;
    product_name: string;
    balance_after: number;
  }>;

  // Antigens to evaluate
  const targetAntigens = options?.antigen
    ? [options.antigen.toUpperCase()]
    : ["PENTA", "MR", "BCG", "PCV", "ROTA", "OPV", "HPV"];

  const antigenAnalyses: StockoutRiskAnalysis[] = [];
  let totalColdSpaceUsed = 0;

  for (const ag of targetAntigens) {
    // Extract antigen-specific empirical history (no synthetic Math.random() fabrication)
    const antigenVacc = vaccHistory.filter((v: any) =>
      (v.vaccine_name || "").toUpperCase().includes(ag)
    );

    const consumptionPoints: HistoricalConsumptionPoint[] = antigenVacc.map((v: any) => ({
      date: new Date(v.day_date).toISOString().slice(0, 10),
      dosesAdministered: Number(v.doses) || 0,
    }));

    // Compute real current stock doses from stock_transactions matching this antigen
    const currentStockDoses = latestBalances
      .filter((b) => b.product_name.toUpperCase().includes(ag))
      .reduce((sum, b) => sum + Math.max(0, Number(b.balance_after) || 0), 0);

    const analysis = predictVaccineStockLogistics({
      facilityId,
      facilityName: facility.name,
      antigen: ag,
      currentStockDoses,
      refrigerator,
      consumptionHistory: consumptionPoints,
      upcomingOutreachCampaigns: upcomingCampaigns,
      forecastDays: daysAhead,
    });

    antigenAnalyses.push(analysis);
    totalColdSpaceUsed += analysis.storageVolumeLitersCurrent;
  }

  // Determine overall facility risk
  const riskPriority: Record<string, number> = {
    critical: 5,
    high: 4,
    medium: 3,
    low: 2,
    optimal: 1,
  };

  let maxRiskValue = 1;
  let overallRisk: FacilityStockForecastReport["overallRisk"] = "optimal";

  antigenAnalyses.forEach((a) => {
    const val = riskPriority[a.riskLevel] || 1;
    if (val > maxRiskValue) {
      maxRiskValue = val;
      overallRisk = a.riskLevel;
    }
  });

  const capacityUtilizationPercent = Math.round(
    (totalColdSpaceUsed / refrigerator.netVaccineStorageLiters) * 100
  );

  return {
    facilityId,
    facilityName: facility.name,
    facilityCode: facility.code || facility.hmis_code,
    generatedAt: new Date().toISOString(),
    refrigerator,
    antigens: antigenAnalyses,
    overallRisk,
    totalColdSpaceUsedLiters: Math.round(totalColdSpaceUsed * 100) / 100,
    refrigeratorCapacityLiters: refrigerator.netVaccineStorageLiters,
    capacityUtilizationPercent,
    activeOutreachCampaignsCount: upcomingCampaigns.length,
  };
}
