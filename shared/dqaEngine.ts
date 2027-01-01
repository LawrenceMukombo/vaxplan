/**
 * WHO Data Quality Assurance (Modules 1-4) & MEASURE Evaluation RDQA Engine
 *
 * Pure deterministic calculations for:
 * - Part 1: Quantitative Data Verification (VF, Cross-Checks 1-3, Consistency Over Time, Multi-Site Summary)
 * - Part 2: Functional System Assessment (6 MEASURE RDQA / 8 WHO CB-DQR domains)
 * - Part 3: WHO Module 2 Discrete Desk Review (Outliers +/-2SD/+/-3SD & Modified Z-score, Internal Consistency Ratios, External Comparison)
 * - Part 4: Two-Stage Probability Proportional to Size (PPS) Cluster Sampling
 */

export type DqaScoringRubric = "who_dqs_0_100" | "measure_1_3" | "who_cbdqr_0_2";

export interface DqaConfig {
  vfMinAcceptablePct: number; // default 90
  vfMaxAcceptablePct: number; // default 110
  vfAmberMinPct: number; // default 80
  vfAmberMaxPct: number; // default 120
  rubric: DqaScoringRubric;
}

export const DEFAULT_DQA_CONFIG: DqaConfig = {
  vfMinAcceptablePct: 90,
  vfMaxAcceptablePct: 110,
  vfAmberMinPct: 80,
  vfAmberMaxPct: 120,
  rubric: "measure_1_3",
};

export interface VerificationResult {
  vf: number | null;
  accuracyPct: number | null;
  variance: number;
  absDeviationScore: number | null; // 1 - |1 - VF|, clamped to [0, 1]
  status: "accurate" | "underreported" | "overreported" | "missing";
  trafficLight: "green" | "amber" | "red";
}

export function computeVerificationFactor(
  recounted: number | null | undefined,
  reported: number | null | undefined,
  config: Partial<DqaConfig> = {},
): VerificationResult {
  const cfg = { ...DEFAULT_DQA_CONFIG, ...config };
  if (recounted == null || reported == null || Number.isNaN(recounted) || Number.isNaN(reported)) {
    return {
      vf: null,
      accuracyPct: null,
      variance: 0,
      absDeviationScore: null,
      status: "missing",
      trafficLight: "red",
    };
  }
  if (reported === 0) {
    if (recounted === 0) {
      return {
        vf: 1,
        accuracyPct: 100,
        variance: 0,
        absDeviationScore: 1,
        status: "accurate",
        trafficLight: "green",
      };
    }
    return {
      vf: null,
      accuracyPct: null,
      variance: recounted,
      absDeviationScore: 0,
      status: "underreported",
      trafficLight: "red",
    };
  }

  const vf = recounted / reported;
  const accuracyPct = Number((vf * 100).toFixed(1));
  const absDeviationScore = Math.max(0, Number((1 - Math.abs(1 - vf)).toFixed(4)));

  let status: VerificationResult["status"] = "accurate";
  if (accuracyPct > cfg.vfMaxAcceptablePct) status = "underreported"; // recounted > reported => under-reporting
  else if (accuracyPct < cfg.vfMinAcceptablePct) status = "overreported"; // recounted < reported => over-reporting

  let trafficLight: VerificationResult["trafficLight"] = "red";
  if (accuracyPct >= cfg.vfMinAcceptablePct && accuracyPct <= cfg.vfMaxAcceptablePct) {
    trafficLight = "green";
  } else if (accuracyPct >= cfg.vfAmberMinPct && accuracyPct <= cfg.vfAmberMaxPct) {
    trafficLight = "amber";
  }

  return {
    vf: Number(vf.toFixed(4)),
    accuracyPct,
    variance: recounted - reported,
    absDeviationScore,
    status,
    trafficLight,
  };
}

export interface SiteVerificationInput {
  siteId: string;
  siteName: string;
  level: "chw" | "facility" | "district" | "province" | "national";
  parentName?: string;
  indicator: string;
  period: string;
  recounted: number;
  reported: number;
  dhis2Reported?: number | null;
  // Documentation Review (WHO Module 4 / MEASURE RDQA)
  docsAvailable?: boolean;
  docsComplete?: boolean;
  docsInPeriod?: boolean;
  // Cross-checks
  crossCheck1Source?: number | null;
  crossCheck1Target?: number | null;
  crossCheck2Source?: number | null;
  crossCheck2Target?: number | null;
  // Cross-check 3: Commodity stock reconciliation d / (a + b - c)
  stockOpening?: number | null;
  stockReceived?: number | null;
  stockClosing?: number | null;
  // Consistency over time
  priorMonth1?: number | null;
  priorMonth2?: number | null;
  priorMonth3?: number | null;
  // Reporting performance
  reportsExpected?: number | null;
  reportsReceived?: number | null;
  reportsOnTime?: number | null;
  reportsComplete?: number | null;
}

export interface MultiSiteVfSummary {
  totalSites: number;
  validVfCount: number;
  meanVf: number;
  meanVfExclZeros: number;
  volumeWeightedVf: number;
  meanAbsDeviationScore: number; // 0..100%
  pctAccurate: number;
  pctUnderreported: number;
  pctOverreported: number;
  pctMissing: number;
  totalRecounted: number;
  totalReported: number;
  totalDhis2: number;
  dhis2DiscrepancyPct: number | null;
  avgReportingCompletenessPct: number | null;
  avgReportingTimelinessPct: number | null;
}

export function computeCommodityCrossCheck(
  dosesAdministered: number,
  openingBalance: number,
  received: number,
  closingBalance: number,
): { consumed: number; ratio: number | null; ratioPct: number | null; trafficLight: "green" | "amber" | "red" } {
  const consumed = openingBalance + received - closingBalance;
  if (consumed <= 0) {
    return { consumed, ratio: null, ratioPct: null, trafficLight: "red" };
  }
  const ratio = Number((dosesAdministered / consumed).toFixed(4));
  const ratioPct = Number((ratio * 100).toFixed(1));
  const trafficLight = ratioPct >= 85 && ratioPct <= 115 ? "green" : ratioPct >= 70 && ratioPct <= 130 ? "amber" : "red";
  return { consumed, ratio, ratioPct, trafficLight };
}

export function computeConsistencyOverTime(
  currentValue: number,
  priorMonths: Array<number | null | undefined>,
): { priorAvg: number | null; ratioPct: number | null; flag: "consistent" | "moderate_shift" | "large_shift" | "insufficient_data" } {
  const valid = priorMonths.filter((v): v is number => typeof v === "number" && !Number.isNaN(v) && v >= 0);
  if (valid.length === 0) {
    return { priorAvg: null, ratioPct: null, flag: "insufficient_data" };
  }
  const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
  if (avg === 0) {
    return { priorAvg: 0, ratioPct: currentValue === 0 ? 100 : null, flag: currentValue === 0 ? "consistent" : "large_shift" };
  }
  const ratioPct = Number(((currentValue / avg) * 100).toFixed(1));
  const diff = Math.abs(ratioPct - 100);
  const flag = diff <= 15 ? "consistent" : diff <= 33 ? "moderate_shift" : "large_shift";
  return { priorAvg: Number(avg.toFixed(1)), ratioPct, flag };
}

export function computeMultiSiteVfSummary(
  sites: SiteVerificationInput[],
  config: Partial<DqaConfig> = {},
): MultiSiteVfSummary {
  const totalSites = sites.length;
  if (totalSites === 0) {
    return {
      totalSites: 0,
      validVfCount: 0,
      meanVf: 0,
      meanVfExclZeros: 0,
      volumeWeightedVf: 0,
      meanAbsDeviationScore: 0,
      pctAccurate: 0,
      pctUnderreported: 0,
      pctOverreported: 0,
      pctMissing: 0,
      totalRecounted: 0,
      totalReported: 0,
      totalDhis2: 0,
      dhis2DiscrepancyPct: null,
      avgReportingCompletenessPct: null,
      avgReportingTimelinessPct: null,
    };
  }

  let accurate = 0;
  let under = 0;
  let over = 0;
  let missing = 0;
  const vfs: number[] = [];
  const vfsNonZero: number[] = [];
  const absScores: number[] = [];
  let totalRecounted = 0;
  let totalReported = 0;
  let totalReportedWithDhis2 = 0;
  let totalDhis2 = 0;
  let hasDhis2 = false;
  const compRates: number[] = [];
  const timeRates: number[] = [];

  for (const s of sites) {
    const res = computeVerificationFactor(s.recounted, s.reported, config);
    if (res.status === "accurate") accurate++;
    else if (res.status === "underreported") under++;
    else if (res.status === "overreported") over++;
    else missing++;

    if (res.vf !== null) {
      vfs.push(res.vf);
      if (res.vf > 0) vfsNonZero.push(res.vf);
    }
    if (res.absDeviationScore !== null) {
      absScores.push(res.absDeviationScore);
    }

    totalRecounted += Number(s.recounted) || 0;
    totalReported += Number(s.reported) || 0;
    if (s.dhis2Reported != null && !Number.isNaN(s.dhis2Reported)) {
      totalReportedWithDhis2 += Number(s.reported) || 0;
      totalDhis2 += Number(s.dhis2Reported);
      hasDhis2 = true;
    }

    if (s.reportsExpected && s.reportsExpected > 0) {
      if (s.reportsComplete != null) compRates.push((s.reportsComplete / s.reportsExpected) * 100);
      if (s.reportsOnTime != null) timeRates.push((s.reportsOnTime / s.reportsExpected) * 100);
    }
  }

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
  const volumeWeightedVf = totalReported > 0 ? totalRecounted / totalReported : 0;
  const dhis2DiscrepancyPct =
    hasDhis2 && totalDhis2 > 0 ? Number((((totalReportedWithDhis2 - totalDhis2) / totalDhis2) * 100).toFixed(1)) : null;

  return {
    totalSites,
    validVfCount: vfs.length,
    meanVf: Number(avg(vfs).toFixed(4)),
    meanVfExclZeros: Number(avg(vfsNonZero).toFixed(4)),
    volumeWeightedVf: Number(volumeWeightedVf.toFixed(4)),
    meanAbsDeviationScore: Number((avg(absScores) * 100).toFixed(1)),
    pctAccurate: Number(((accurate / totalSites) * 100).toFixed(1)),
    pctUnderreported: Number(((under / totalSites) * 100).toFixed(1)),
    pctOverreported: Number(((over / totalSites) * 100).toFixed(1)),
    pctMissing: Number(((missing / totalSites) * 100).toFixed(1)),
    totalRecounted,
    totalReported,
    totalDhis2,
    dhis2DiscrepancyPct,
    avgReportingCompletenessPct: compRates.length ? Number(avg(compRates).toFixed(1)) : null,
    avgReportingTimelinessPct: timeRates.length ? Number(avg(timeRates).toFixed(1)) : null,
  };
}

// ─── Part 2: System Assessment Domains (MEASURE RDQA 6 + WHO CB-DQR 8) ──────

export interface SystemAssessmentQuestion {
  id: string;
  domainId: string;
  text: string;
  framework: "measure_rdqa" | "who_cbdqr" | "both";
}

export interface SystemAssessmentDomain {
  id: string;
  name: string;
  shortName: string;
  framework: "measure_rdqa" | "who_cbdqr" | "both";
  questions: SystemAssessmentQuestion[];
}

export const DEFAULT_SYSTEM_DOMAINS: SystemAssessmentDomain[] = [
  {
    id: "me_structure",
    name: "I. M&E Structure, Functions & Capabilities",
    shortName: "M&E Structure",
    framework: "both",
    questions: [
      { id: "q1_1", domainId: "me_structure", text: "Designated staff responsible for reviewing aggregated data quality before submission", framework: "both" },
      { id: "q1_2", domainId: "me_structure", text: "All relevant data management staff have received M&E / HMIS training in the past 24 months", framework: "both" },
      { id: "q1_3", domainId: "me_structure", text: "Clear written roles and responsibilities for recording, tallying, and reporting immunization data", framework: "both" },
    ],
  },
  {
    id: "indicator_defs",
    name: "II. Indicator Definitions & Reporting Guidelines",
    shortName: "Indicators & SOPs",
    framework: "both",
    questions: [
      { id: "q2_1", domainId: "indicator_defs", text: "Written operational indicator definitions (e.g., Penta1, Penta3, MR1, Zero-Dose) available on-site", framework: "both" },
      { id: "q2_2", domainId: "indicator_defs", text: "Written reporting guidelines specifying submission deadlines, frequency, and recipients are posted", framework: "both" },
    ],
  },
  {
    id: "data_collection",
    name: "III. Data Collection & Reporting Forms/Tools",
    shortName: "Collection Tools",
    framework: "both",
    questions: [
      { id: "q3_1", domainId: "data_collection", text: "Standardized immunization registers, tally sheets, and monthly summary forms are consistently used", framework: "both" },
      { id: "q3_2", domainId: "data_collection", text: "Zero stock-outs of primary source registers or child health cards in the last 6 months", framework: "both" },
      { id: "q3_3", domainId: "data_collection", text: "Source documents are archived securely and retrievable for audit (at least 3 years)", framework: "both" },
    ],
  },
  {
    id: "data_management",
    name: "IV. Data Management Processes & Quality Controls",
    shortName: "Data Management",
    framework: "both",
    questions: [
      { id: "q4_1", domainId: "data_management", text: "Routine mathematical and logical verification performed before monthly report sign-off", framework: "both" },
      { id: "q4_2", domainId: "data_management", text: "Clear procedure exists to avoid double-counting outreach and fixed-post doses", framework: "both" },
      { id: "q4_3", domainId: "data_management", text: "Data backup, confidentiality, and offline-sync conflict resolution procedures are followed", framework: "both" },
    ],
  },
  {
    id: "national_links",
    name: "V. Links with National Reporting System (DHIS2/HMIS)",
    shortName: "HMIS / DHIS2 Links",
    framework: "both",
    questions: [
      { id: "q5_1", domainId: "national_links", text: "Facility reports through the single national HMIS/DHIS2 channel without parallel duplication", framework: "both" },
      { id: "q5_2", domainId: "national_links", text: "Unique facility and catchment identifiers align with the national Master Facility List (MFL)", framework: "both" },
    ],
  },
  {
    id: "data_use",
    name: "VI. Data Use, Monitoring Charts & Feedback",
    shortName: "Data Use & Feedback",
    framework: "both",
    questions: [
      { id: "q6_1", domainId: "data_use", text: "Up-to-date immunization monitoring chart (coverage & dropout) is displayed and reviewed monthly", framework: "both" },
      { id: "q6_2", domainId: "data_use", text: "Documented feedback from district/provincial supervisors was received and acted upon", framework: "both" },
    ],
  },
  {
    id: "chw_supervision",
    name: "VII. Community Health Worker (CHW) Data & Supervision",
    shortName: "CHW Supervision",
    framework: "who_cbdqr",
    questions: [
      { id: "q7_1", domainId: "chw_supervision", text: "CHW community registers and defaulter lists are reconciled monthly with health facility records", framework: "who_cbdqr" },
      { id: "q7_2", domainId: "chw_supervision", text: "CHWs receive documented supportive supervision covering data recording accuracy", framework: "who_cbdqr" },
    ],
  },
  {
    id: "denominators",
    name: "VIII. Target Denominators & Catchment Alignment",
    shortName: "Denominators",
    framework: "who_cbdqr",
    questions: [
      { id: "q8_1", domainId: "denominators", text: "Target population denominators (surviving infants, <5y) are reconciled with headcount/census data", framework: "who_cbdqr" },
      { id: "q8_2", domainId: "denominators", text: "Catchment settlement list is updated annually to capture new, nomadic, or displaced populations", framework: "who_cbdqr" },
    ],
  },
];

export function normalizeRubricScoreToPct(rawScore: number, rubric: DqaScoringRubric): number {
  if (rubric === "measure_1_3") {
    // 1 = No (0%), 2 = Partly (50%), 3 = Yes (100%)
    const clamped = Math.max(1, Math.min(3, rawScore));
    return Number((((clamped - 1) / 2) * 100).toFixed(1));
  }
  if (rubric === "who_cbdqr_0_2") {
    // 0 = No (0%), 1 = Partly (50%), 2 = Yes (100%)
    const clamped = Math.max(0, Math.min(2, rawScore));
    return Number(((clamped / 2) * 100).toFixed(1));
  }
  return Math.max(0, Math.min(100, Number(rawScore.toFixed(1))));
}

export function computeSystemDomainScores(
  domains: SystemAssessmentDomain[],
  answers: Record<string, number>,
  rubric: DqaScoringRubric,
): { domainScores: Array<{ domainId: string; name: string; shortName: string; scorePct: number; answered: number; total: number }>; overallQualityIndex: number } {
  const domainScores = domains.map((d) => {
    const answeredVals = d.questions
      .map((q) => answers[q.id])
      .filter((v): v is number => typeof v === "number" && !Number.isNaN(v));
    const pcts = answeredVals.map((v) => normalizeRubricScoreToPct(v, rubric));
    const scorePct = pcts.length ? Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(1)) : 0;
    return {
      domainId: d.id,
      name: d.name,
      shortName: d.shortName,
      scorePct,
      answered: answeredVals.length,
      total: d.questions.length,
    };
  });

  const populated = domainScores.filter((d) => d.answered > 0);
  const overallQualityIndex = populated.length
    ? Number((populated.reduce((a, b) => a + b.scorePct, 0) / populated.length).toFixed(1))
    : 0;

  return { domainScores, overallQualityIndex };
}

// ─── Part 3: WHO Module 2 Discrete Desk Review (Outliers & Ratios) ──────────

export interface DeskReviewPoint {
  period: string;
  value: number;
}

export interface DeskReviewOutlierResult extends DeskReviewPoint {
  zScore: number;
  modifiedZScore: number;
  outlierLevel: "none" | "moderate_2sd" | "extreme_3sd" | "extreme_mod_z";
}

export function computeDeskReviewOutliers(series: DeskReviewPoint[]): {
  mean: number;
  sd: number;
  median: number;
  mad: number;
  points: DeskReviewOutlierResult[];
  moderateCount: number;
  extremeCount: number;
} {
  if (series.length === 0) {
    return { mean: 0, sd: 0, median: 0, mad: 0, points: [], moderateCount: 0, extremeCount: 0 };
  }
  const vals = series.map((s) => s.value);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
  const sd = Math.sqrt(variance);

  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];

  const absDevs = vals.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
  const mad = absDevs.length % 2 === 0 ? (absDevs[mid - 1] + absDevs[mid]) / 2 : absDevs[mid];

  let moderateCount = 0;
  let extremeCount = 0;

  const points: DeskReviewOutlierResult[] = series.map((pt) => {
    const zScore = sd > 0 ? Number(((pt.value - mean) / sd).toFixed(2)) : 0;
    const modifiedZScore = mad > 0 ? Number(((0.6745 * (pt.value - median)) / mad).toFixed(2)) : 0;

    let outlierLevel: DeskReviewOutlierResult["outlierLevel"] = "none";
    if (Math.abs(modifiedZScore) > 3.5) {
      outlierLevel = "extreme_mod_z";
      extremeCount++;
    } else if (Math.abs(zScore) >= 3) {
      outlierLevel = "extreme_3sd";
      extremeCount++;
    } else if (Math.abs(zScore) >= 2) {
      outlierLevel = "moderate_2sd";
      moderateCount++;
    }

    return { ...pt, zScore, modifiedZScore, outlierLevel };
  });

  return {
    mean: Number(mean.toFixed(1)),
    sd: Number(sd.toFixed(1)),
    median: Number(median.toFixed(1)),
    mad: Number(mad.toFixed(1)),
    points,
    moderateCount,
    extremeCount,
  };
}

export function computeRelatedIndicatorRatio(
  indicatorAValue: number,
  indicatorBValue: number,
  expectedMinRatio = 0.9,
  expectedMaxRatio = 1.25,
): { ratio: number | null; dropoutPct: number | null; consistent: boolean } {
  if (indicatorBValue <= 0) {
    return { ratio: null, dropoutPct: null, consistent: false };
  }
  const ratio = Number((indicatorAValue / indicatorBValue).toFixed(3));
  const dropoutPct = indicatorAValue > 0 ? Number((((indicatorAValue - indicatorBValue) / indicatorAValue) * 100).toFixed(1)) : null;
  const consistent = ratio >= expectedMinRatio && ratio <= expectedMaxRatio;
  return { ratio, dropoutPct, consistent };
}

// ─── Part 4: Two-Stage PPS Cluster Sampling Calculator ──────────────────────

export interface PpsSiteCandidate {
  id: string;
  name: string;
  population: number;
}

export interface PpsSelectedSite extends PpsSiteCandidate {
  cumulativeStart: number;
  cumulativeEnd: number;
  selectionPoint: number;
  selectionProbabilityPct: number;
}

export function computePpsClusterSample(
  candidates: PpsSiteCandidate[],
  sampleSize: number,
  randomStartFraction = 0.37, // deterministic default in (0, 1]
): {
  totalPopulation: number;
  samplingInterval: number;
  randomStart: number;
  selected: PpsSelectedSite[];
} {
  const valid = candidates.filter((c) => c.population > 0);
  if (valid.length === 0 || sampleSize <= 0) {
    return { totalPopulation: 0, samplingInterval: 0, randomStart: 0, selected: [] };
  }

  const totalPopulation = valid.reduce((sum, c) => sum + c.population, 0);
  const effectiveSample = Math.min(sampleSize, valid.length);
  const samplingInterval = totalPopulation / effectiveSample;
  const clampedFrac = Math.max(0.0001, Math.min(0.9999, randomStartFraction));
  const randomStart = Number((clampedFrac * samplingInterval).toFixed(2));

  const cumulative: Array<PpsSiteCandidate & { start: number; end: number }> = [];
  let running = 0;
  for (const c of valid) {
    cumulative.push({ ...c, start: running, end: running + c.population });
    running += c.population;
  }

  const selected: PpsSelectedSite[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < effectiveSample; i++) {
    const point = randomStart + i * samplingInterval;
    const match = cumulative.find((c) => point > c.start && point <= c.end) || cumulative[0];
    if (match && !seenIds.has(match.id)) {
      seenIds.add(match.id);
      selected.push({
        id: match.id,
        name: match.name,
        population: match.population,
        cumulativeStart: match.start + 1,
        cumulativeEnd: match.end,
        selectionPoint: Number(point.toFixed(1)),
        selectionProbabilityPct: Number(((match.population / totalPopulation) * 100).toFixed(1)),
      });
    }
  }

  return {
    totalPopulation,
    samplingInterval: Number(samplingInterval.toFixed(2)),
    randomStart,
    selected,
  };
}
