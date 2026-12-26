import { describe, it, expect } from "vitest";
import {
  computeVerificationFactor,
  computeMultiSiteVfSummary,
  computeCommodityCrossCheck,
  computeConsistencyOverTime,
  computeSystemDomainScores,
  DEFAULT_SYSTEM_DOMAINS,
  computeDeskReviewOutliers,
  computeRelatedIndicatorRatio,
  computePpsClusterSample,
} from "../dqaEngine";
import {
  getLqasDecisionRule,
  evaluateLqasLot,
  evaluateMultiLotBatch,
} from "../lqasEngine";
import {
  createRolloutPreset,
  computeRolloutBudget,
} from "../rolloutCalculator";

describe("DQA / RDQA / CB-DQR Engine", () => {
  it("classifies Verification Factor accurately within 90-110% WHO band", () => {
    const accurate = computeVerificationFactor(100, 100);
    expect(accurate.vf).toBe(1);
    expect(accurate.status).toBe("accurate");
    expect(accurate.trafficLight).toBe("green");

    const under = computeVerificationFactor(125, 100);
    expect(under.vf).toBe(1.25);
    expect(under.status).toBe("underreported");
    expect(under.trafficLight).toBe("red");

    const over = computeVerificationFactor(84, 100);
    expect(over.status).toBe("overreported");
    expect(over.trafficLight).toBe("amber");
  });

  it("computes multi-site volume-weighted VF, abs deviation, and DHIS2 discrepancy", () => {
    const summary = computeMultiSiteVfSummary([
      { siteId: "1", siteName: "Clinic A", level: "facility", indicator: "Penta3", period: "2026-Q4", recounted: 100, reported: 100, dhis2Reported: 100 },
      { siteId: "2", siteName: "Clinic B", level: "facility", indicator: "Penta3", period: "2026-Q4", recounted: 180, reported: 200, dhis2Reported: 200 },
      { siteId: "3", siteName: "Clinic C", level: "facility", indicator: "Penta3", period: "2026-Q4", recounted: 60, reported: 50, dhis2Reported: 50 },
    ]);
    expect(summary.totalSites).toBe(3);
    expect(summary.volumeWeightedVf).toBeCloseTo(340 / 350, 3);
    expect(summary.pctAccurate).toBeCloseTo(66.7, 1);
    expect(summary.pctUnderreported).toBeCloseTo(33.3, 1);
    expect(summary.dhis2DiscrepancyPct).toBe(0);
  });

  it("computes commodity cross-check d/(a+b-c) and consistency over time", () => {
    const cc = computeCommodityCrossCheck(95, 50, 100, 50); // consumed = 100
    expect(cc.consumed).toBe(100);
    expect(cc.ratioPct).toBe(95);
    expect(cc.trafficLight).toBe("green");

    const ct = computeConsistencyOverTime(150, [100, 102, 98]);
    expect(ct.priorAvg).toBe(100);
    expect(ct.ratioPct).toBe(150);
    expect(ct.flag).toBe("large_shift");
  });

  it("scores MEASURE 1-3 system assessment domains and WHO Module 2 outliers", () => {
    const answers: Record<string, number> = {};
    DEFAULT_SYSTEM_DOMAINS.forEach((d) => d.questions.forEach((q) => (answers[q.id] = 3)));
    const sys = computeSystemDomainScores(DEFAULT_SYSTEM_DOMAINS, answers, "measure_1_3");
    expect(sys.overallQualityIndex).toBe(100);

    const desk = computeDeskReviewOutliers([
      { period: "Jan", value: 100 },
      { period: "Feb", value: 102 },
      { period: "Mar", value: 98 },
      { period: "Apr", value: 101 },
      { period: "May", value: 99 },
      { period: "Jun", value: 400 }, // extreme outlier
    ]);
    expect(desk.extremeCount).toBeGreaterThanOrEqual(1);

    const ratio = computeRelatedIndicatorRatio(100, 92);
    expect(ratio.consistent).toBe(true);
    expect(ratio.dropoutPct).toBe(8);
  });

  it("performs deterministic Two-Stage PPS Cluster Sampling", () => {
    const pps = computePpsClusterSample(
      [
        { id: "f1", name: "HF 1", population: 5000 },
        { id: "f2", name: "HF 2", population: 15000 },
        { id: "f3", name: "HF 3", population: 10000 },
        { id: "f4", name: "HF 4", population: 20000 },
      ],
      2,
      0.5,
    );
    expect(pps.totalPopulation).toBe(50000);
    expect(pps.samplingInterval).toBe(25000);
    expect(pps.selected.length).toBe(2);
  });
});

describe("LQAS & RCM Intelligence Engine", () => {
  it("looks up exact LQAS SOP 2022 decision rules for n=19", () => {
    const r80 = getLqasDecisionRule(19, 80);
    expect(r80.decisionRule).toBe(13);
    expect(r80.alphaBetaRisk).toBe("low_le_10");

    const r90 = getLqasDecisionRule(19, 90);
    expect(r90.decisionRule).toBe(15);

    const smallSample = getLqasDecisionRule(13, 60);
    expect(smallSample.decisionRule).toBe(6);
    expect(smallSample.alphaBetaRisk).toBe("high_gt_15");
  });

  it("evaluates WHO SIA 60-child LQAS and 20-HH RCM accurately", () => {
    const pass60 = evaluateLqasLot({
      lotId: "L1",
      lotName: "District A",
      protocol: "who_sia_60",
      sampleSize: 60,
      sampledCount: 60,
      vaccinatedCount: 57, // 3 unvax -> pass
    });
    expect(pass60.status).toBe("pass");
    expect(pass60.trafficLight).toBe("green");

    const fail60 = evaluateLqasLot({
      lotId: "L2",
      lotName: "District B",
      protocol: "who_sia_60",
      sampleSize: 60,
      sampledCount: 60,
      vaccinatedCount: 50, // 10 unvax -> fail
    });
    expect(fail60.status).toBe("fail");
    expect(fail60.trafficLight).toBe("red");

    const failRcm = evaluateLqasLot({
      lotId: "R1",
      lotName: "Ward 4",
      protocol: "who_rcm_20",
      sampleSize: 20,
      sampledCount: 20,
      vaccinatedCount: 17, // 3 unvax > 2 -> fail
    });
    expect(failRcm.status).toBe("fail");
  });

  it("aggregates multi-lot batch coverage, 95% CI, and mop-up priority queue", () => {
    const batch = evaluateMultiLotBatch([
      { lotId: "A", lotName: "Lot A", protocol: "who_sia_60", sampleSize: 60, sampledCount: 60, vaccinatedCount: 58, lotPopulation: 10000 },
      { lotId: "B", lotName: "Lot B", protocol: "who_sia_60", sampleSize: 60, sampledCount: 60, vaccinatedCount: 48, lotPopulation: 10000 },
    ]);
    expect(batch.totalLots).toBe(2);
    expect(batch.passedCount).toBe(1);
    expect(batch.failedCount).toBe(1);
    expect(batch.mopUpPriorityQueue[0].lotId).toBe("B");
    expect(batch.weightedCoveragePct).toBeCloseTo(88.3, 1);
    expect(batch.ci95LowerPct).toBeLessThan(batch.weightedCoveragePct);
    expect(batch.ci95UpperPct).toBeGreaterThan(batch.weightedCoveragePct);
  });
});

describe("Public Rollout Plan & Budget Calculator Engine", () => {
  it("matches VaxPlan_District_Rollout_Budget.xlsx district baseline totals exactly", () => {
    const { params, items } = createRolloutPreset("district");
    const summary = computeRolloutBudget(params, items);
    // Hardware CAPEX: 60*175 (10500) + 60*35 (2100) + 22*550 (12100) + 2*900 (1800) + 1*450 (450) = 26,950
    expect(summary.capexTotalUsd).toBe(26950);
    // Connectivity OPEX (6 mo): (60*5 + 22*10 + 1*80) * 6 = 600 * 6 = 3,600
    expect(summary.opexTotalUsd).toBe(3600);
    // Grand total = 30,550 USD = 687,375 ZMW; Avg/Facility = 1,388.64 USD
    expect(summary.grandTotalUsd).toBe(30550);
    expect(summary.grandTotalLocal).toBe(687375);
    expect(summary.costPerFacilityUsd).toBe(1388.64);
  });

  it("scales cleanly for provincial and national presets", () => {
    const prov = createRolloutPreset("provincial");
    const provSummary = computeRolloutBudget(prov.params, prov.items);
    expect(provSummary.grandTotalUsd).toBeGreaterThan(100000);

    const nat = createRolloutPreset("national");
    const natSummary = computeRolloutBudget(nat.params, nat.items);
    expect(natSummary.grandTotalUsd).toBeGreaterThan(1000000);
  });
});
