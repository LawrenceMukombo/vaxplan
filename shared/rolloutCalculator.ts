/**
 * Public National, Provincial & District Rollout Plan & Budget Calculator Engine
 *
 * Grounded in VaxPlan_District_Rollout_Budget.xlsx and WHO MLM Module 13 (Planning SIAs).
 * Supports District, Provincial, and National tiers with live unit economics, FX conversion,
 * customizable CAPEX/OPEX/Training line items, and phased rollout milestones.
 */

export type RolloutTier = "district" | "provincial" | "national";

export type BudgetCategory =
  | "server_hosting_capex"
  | "hardware_field_capex"
  | "connectivity_opex"
  | "training_supervision_me";

export interface RolloutParameters {
  jurisdictionName: string;
  tier: RolloutTier;
  currencyCode: string;
  exchangeRateToUsd: number;
  provincesCount: number;
  districtsCount: number;
  facilitiesCount: number;
  chwsPerFacility: number;
  rolloutMonths: number;
  hostingModel: "national_moh_shared" | "dedicated_cloud" | "hybrid_onprem";
  contingencyPct: number;
}

export interface RolloutLineItem {
  id: string;
  category: BudgetCategory;
  name: string;
  unitLabel: string;
  quantity: number;
  unitCostUsd: number;
  monthsMultiplier: boolean; // true for recurring monthly OPEX items
  notes: string;
  formulaLink?: "chws" | "facilities" | "districts" | "provinces" | "fixed";
}

export interface RolloutMilestone {
  id: string;
  phase: "pre_rollout" | "procurement" | "training" | "go_live" | "evaluation";
  timelineWindow: string; // e.g. T-12W, T-8W, Month 1-3
  activity: string;
  responsibleLead: string;
  deliverable: string;
  readinessPct: number; // 0..100 for traffic-light tracking
}

export const CATEGORY_LABELS: Record<BudgetCategory, string> = {
  server_hosting_capex: "2. Server & Hosting (CAPEX)",
  hardware_field_capex: "3. Hardware & Field Gear (CAPEX)",
  connectivity_opex: "4. Recurring Connectivity (OPEX)",
  training_supervision_me: "5. Training, Supervision & M&E (Rollout)",
};

export function createRolloutPreset(tier: RolloutTier): {
  params: RolloutParameters;
  items: RolloutLineItem[];
  milestones: RolloutMilestone[];
} {
  if (tier === "district") {
    const params: RolloutParameters = {
      jurisdictionName: "District Health Office (Pilot District)",
      tier: "district",
      currencyCode: "ZMW",
      exchangeRateToUsd: 22.5,
      provincesCount: 1,
      districtsCount: 1,
      facilitiesCount: 22,
      chwsPerFacility: 2.73,
      rolloutMonths: 6,
      hostingModel: "national_moh_shared",
      contingencyPct: 0,
    };
    const items: RolloutLineItem[] = [
      {
        id: "srv-1",
        category: "server_hosting_capex",
        name: "National MoH Workspace Allocation",
        unitLabel: "Workspace",
        quantity: 1,
        unitCostUsd: 0,
        monthsMultiplier: false,
        notes: "Zero marginal server cost on existing National MoH VaxPlan workspace",
        formulaLink: "fixed",
      },
      {
        id: "hw-1",
        category: "hardware_field_capex",
        name: "CHW Rugged Android Smartphones",
        unitLabel: "Devices",
        quantity: 60,
        unitCostUsd: 175,
        monthsMultiplier: false,
        notes: "Offline-capable PWA/Android devices (~2.73 CHWs per facility)",
        formulaLink: "chws",
      },
      {
        id: "hw-2",
        category: "hardware_field_capex",
        name: "Solar / Heavy-Duty Power Banks (20,000mAh)",
        unitLabel: "Units",
        quantity: 60,
        unitCostUsd: 35,
        monthsMultiplier: false,
        notes: "Field battery backup for remote outreach sessions",
        formulaLink: "chws",
      },
      {
        id: "hw-3",
        category: "hardware_field_capex",
        name: "Health Facility Laptops (In-Charge / EPI)",
        unitLabel: "Laptops",
        quantity: 22,
        unitCostUsd: 550,
        monthsMultiplier: false,
        notes: "1 laptop per health facility for microplan builder & reporting",
        formulaLink: "facilities",
      },
      {
        id: "hw-4",
        category: "hardware_field_capex",
        name: "District EPI & GIS Officer Laptops",
        unitLabel: "Laptops",
        quantity: 2,
        unitCostUsd: 900,
        monthsMultiplier: false,
        notes: "High-memory GIS & supervision laptops for District Health Office",
        formulaLink: "fixed",
      },
      {
        id: "hw-5",
        category: "hardware_field_capex",
        name: "District Connectivity & Solar Backup Kit",
        unitLabel: "Kit",
        quantity: 1,
        unitCostUsd: 450,
        monthsMultiplier: false,
        notes: "4G/5G router + UPS/inverter for uninterrupted district sync",
        formulaLink: "districts",
      },
      {
        id: "opex-1",
        category: "connectivity_opex",
        name: "CHW Monthly Mobile Data SIM Bundles",
        unitLabel: "SIMs / Month",
        quantity: 60,
        unitCostUsd: 5,
        monthsMultiplier: true,
        notes: "Periodic delta sync & offline map tile updates",
        formulaLink: "chws",
      },
      {
        id: "opex-2",
        category: "connectivity_opex",
        name: "Health Facility MiFi / Data Bundles",
        unitLabel: "MiFi / Month",
        quantity: 22,
        unitCostUsd: 10,
        monthsMultiplier: true,
        notes: "Weekly facility microplan & DHIS2 reporting sync",
        formulaLink: "facilities",
      },
      {
        id: "opex-3",
        category: "connectivity_opex",
        name: "District Health Office Internet Link",
        unitLabel: "Link / Month",
        quantity: 1,
        unitCostUsd: 80,
        monthsMultiplier: true,
        notes: "Dedicated district broadband for GIS & real-time dashboards",
        formulaLink: "districts",
      },
    ];
    return { params, items, milestones: createDefaultMilestones("district") };
  }

  if (tier === "provincial") {
    const params: RolloutParameters = {
      jurisdictionName: "Provincial Health Directorate",
      tier: "provincial",
      currencyCode: "ZMW",
      exchangeRateToUsd: 22.5,
      provincesCount: 1,
      districtsCount: 10,
      facilitiesCount: 180,
      chwsPerFacility: 2.75,
      rolloutMonths: 9,
      hostingModel: "national_moh_shared",
      contingencyPct: 5,
    };
    const chws = Math.round(params.facilitiesCount * params.chwsPerFacility);
    const items: RolloutLineItem[] = [
      { id: "srv-1", category: "server_hosting_capex", name: "Provincial Dedicated Staging & GIS Tile Cache Node", unitLabel: "Node", quantity: 1, unitCostUsd: 1800, monthsMultiplier: false, notes: "Regional offline MBTiles & PostGIS mirror", formulaLink: "provinces" },
      { id: "hw-1", category: "hardware_field_capex", name: "CHW Rugged Android Smartphones", unitLabel: "Devices", quantity: chws, unitCostUsd: 175, monthsMultiplier: false, notes: "Field offline capture devices", formulaLink: "chws" },
      { id: "hw-2", category: "hardware_field_capex", name: "Solar Power Banks (20,000mAh)", unitLabel: "Units", quantity: chws, unitCostUsd: 35, monthsMultiplier: false, notes: "Off-grid outreach charging", formulaLink: "chws" },
      { id: "hw-3", category: "hardware_field_capex", name: "Health Facility Laptops", unitLabel: "Laptops", quantity: 180, unitCostUsd: 550, monthsMultiplier: false, notes: "1 per health facility", formulaLink: "facilities" },
      { id: "hw-4", category: "hardware_field_capex", name: "District EPI & GIS Officer Laptops (2/District)", unitLabel: "Laptops", quantity: 20, unitCostUsd: 900, monthsMultiplier: false, notes: "2 high-spec laptops per district", formulaLink: "fixed" },
      { id: "hw-5", category: "hardware_field_capex", name: "District Connectivity & Solar Backup Kits", unitLabel: "Kits", quantity: 10, unitCostUsd: 450, monthsMultiplier: false, notes: "1 kit per district", formulaLink: "districts" },
      { id: "opex-1", category: "connectivity_opex", name: "CHW Monthly Data SIM Bundles", unitLabel: "SIMs / Month", quantity: chws, unitCostUsd: 5, monthsMultiplier: true, notes: "Recurring field sync", formulaLink: "chws" },
      { id: "opex-2", category: "connectivity_opex", name: "Facility MiFi Data Bundles", unitLabel: "MiFi / Month", quantity: 180, unitCostUsd: 10, monthsMultiplier: true, notes: "Facility sync & reporting", formulaLink: "facilities" },
      { id: "opex-3", category: "connectivity_opex", name: "District Internet Links", unitLabel: "Links / Month", quantity: 10, unitCostUsd: 80, monthsMultiplier: true, notes: "District HQ connectivity", formulaLink: "districts" },
      { id: "trn-1", category: "training_supervision_me", name: "Provincial Training of Trainers (ToT) Workshop", unitLabel: "Workshops", quantity: 2, unitCostUsd: 3500, monthsMultiplier: false, notes: "District EPI, M&E & GIS trainers", formulaLink: "fixed" },
      { id: "trn-2", category: "training_supervision_me", name: "District Cascade Facility & CHW Training", unitLabel: "Districts", quantity: 10, unitCostUsd: 2400, monthsMultiplier: false, notes: "Hands-on microplanning, GIS & offline sync", formulaLink: "districts" },
      { id: "trn-3", category: "training_supervision_me", name: "Quarterly Supportive Supervision, DQA & LQAS", unitLabel: "Districts", quantity: 10, unitCostUsd: 950, monthsMultiplier: false, notes: "Post-rollout DQA & LQAS verification", formulaLink: "districts" },
    ];
    return { params, items, milestones: createDefaultMilestones("provincial") };
  }

  // National rollout preset
  const params: RolloutParameters = {
    jurisdictionName: "National Ministry of Health (EPI Program)",
    tier: "national",
    currencyCode: "USD",
    exchangeRateToUsd: 1,
    provincesCount: 10,
    districtsCount: 116,
    facilitiesCount: 1800,
    chwsPerFacility: 2.5,
    rolloutMonths: 12,
    hostingModel: "hybrid_onprem",
    contingencyPct: 7.5,
  };
  const chws = Math.round(params.facilitiesCount * params.chwsPerFacility);
  const items: RolloutLineItem[] = [
    { id: "srv-1", category: "server_hosting_capex", name: "National MoH Data Center / Cloud Cluster (HA + PostGIS + Backups)", unitLabel: "Cluster / Year", quantity: 1, unitCostUsd: 18500, monthsMultiplier: false, notes: "High-availability primary + failover + encrypted daily backups", formulaLink: "fixed" },
    { id: "srv-2", category: "server_hosting_capex", name: "DHIS2 / FHIR Interoperability & National MFL Sync Setup", unitLabel: "Integration", quantity: 1, unitCostUsd: 12000, monthsMultiplier: false, notes: "National HMIS, WorldPop & GRID3 pipeline configuration", formulaLink: "fixed" },
    { id: "hw-1", category: "hardware_field_capex", name: "CHW Rugged Android Smartphones", unitLabel: "Devices", quantity: chws, unitCostUsd: 165, monthsMultiplier: false, notes: "Bulk national procurement pricing", formulaLink: "chws" },
    { id: "hw-2", category: "hardware_field_capex", name: "Solar Power Banks (20,000mAh)", unitLabel: "Units", quantity: chws, unitCostUsd: 32, monthsMultiplier: false, notes: "Bulk procurement for off-grid CHWs", formulaLink: "chws" },
    { id: "hw-3", category: "hardware_field_capex", name: "Health Facility Laptops", unitLabel: "Laptops", quantity: 1800, unitCostUsd: 520, monthsMultiplier: false, notes: "Bulk national tender price per facility", formulaLink: "facilities" },
    { id: "hw-4", category: "hardware_field_capex", name: "District & Provincial GIS/EPI Workstations", unitLabel: "Workstations", quantity: 252, unitCostUsd: 880, monthsMultiplier: false, notes: "2 per district + 2 per province", formulaLink: "fixed" },
    { id: "hw-5", category: "hardware_field_capex", name: "District Connectivity & Solar Backup Kits", unitLabel: "Kits", quantity: 116, unitCostUsd: 420, monthsMultiplier: false, notes: "1 per district", formulaLink: "districts" },
    { id: "opex-1", category: "connectivity_opex", name: "CHW Monthly Mobile Data SIMs (Zero-Rated / Bulk)", unitLabel: "SIMs / Month", quantity: chws, unitCostUsd: 4, monthsMultiplier: true, notes: "Negotiated national telecom bulk rate", formulaLink: "chws" },
    { id: "opex-2", category: "connectivity_opex", name: "Health Facility MiFi Bundles", unitLabel: "MiFi / Month", quantity: 1800, unitCostUsd: 9, monthsMultiplier: true, notes: "Monthly facility connectivity", formulaLink: "facilities" },
    { id: "opex-3", category: "connectivity_opex", name: "District & Provincial Broadband Links", unitLabel: "Links / Month", quantity: 126, unitCostUsd: 75, monthsMultiplier: true, notes: "District + provincial HQ connectivity", formulaLink: "fixed" },
    { id: "trn-1", category: "training_supervision_me", name: "National Master ToT & SOP Customization", unitLabel: "Provinces", quantity: 10, unitCostUsd: 6500, monthsMultiplier: false, notes: "National & provincial master trainers", formulaLink: "provinces" },
    { id: "trn-2", category: "training_supervision_me", name: "District Cascade Training & Microplan Labs", unitLabel: "Districts", quantity: 116, unitCostUsd: 2100, monthsMultiplier: false, notes: "Facility in-charges & CHW field workshops", formulaLink: "districts" },
    { id: "trn-3", category: "training_supervision_me", name: "National DQA, LQAS & Post-Rollout Evaluation", unitLabel: "Provinces", quantity: 10, unitCostUsd: 8500, monthsMultiplier: false, notes: "Independent WHO DQA + LQAS quality audit", formulaLink: "provinces" },
  ];
  return { params, items, milestones: createDefaultMilestones("national") };
}

export function createDefaultMilestones(tier: RolloutTier): RolloutMilestone[] {
  const lead =
    tier === "national"
      ? "National EPI Manager & HMIS Director"
      : tier === "provincial"
        ? "Provincial Health Director & EPI Focal Point"
        : "District Medical Officer & EPI Coordinator";

  return [
    {
      id: "ms-1",
      phase: "pre_rollout",
      timelineWindow: "T-12W to T-9W",
      activity: "Governance charter, Master Facility List (MFL) verification, & GIS boundary upload",
      responsibleLead: lead,
      deliverable: "Validated MFL, admin boundaries, & catchment polygons in VaxPlan",
      readinessPct: 85,
    },
    {
      id: "ms-2",
      phase: "pre_rollout",
      timelineWindow: "T-8W to T-6W",
      activity: "Country theme, immunization schedule, antigen catalogue, & DHIS2 mapping",
      responsibleLead: "HMIS / Digital Health Team",
      deliverable: "Configured tenant with national colors, vaccines, & DHIS2 data elements",
      readinessPct: 80,
    },
    {
      id: "ms-3",
      phase: "procurement",
      timelineWindow: "T-8W to T-4W",
      activity: "Procure, pre-load offline PWA/APK, and distribute CHW phones, laptops, & power banks",
      responsibleLead: "Logistics & Supply Chain Unit",
      deliverable: "100% hardware tagged, MDM-enrolled, and delivered to facilities",
      readinessPct: 65,
    },
    {
      id: "ms-4",
      phase: "training",
      timelineWindow: "T-4W to T-2W",
      activity: "Cascade ToT & hands-on facility/CHW training on microplanning, offline sync, & cold chain",
      responsibleLead: "EPI Training & Supervision Team",
      deliverable: "Signed attendance rosters & >=85% practical competency pass rate",
      readinessPct: 70,
    },
    {
      id: "ms-5",
      phase: "go_live",
      timelineWindow: "Month 1 to Month 3",
      activity: "Live routine/SIA microplan rollout, weekly sync monitoring, & helpdesk support",
      responsibleLead: "District EPI & GIS Officers",
      deliverable: ">=90% facilities submitting weekly microplans & session tallies",
      readinessPct: 75,
    },
    {
      id: "ms-6",
      phase: "evaluation",
      timelineWindow: "Month 4 to End",
      activity: "Independent WHO DQA (VF 90-110%), LQAS lot verification, & sustainability transition",
      responsibleLead: "M&E & Quality Assurance Unit",
      deliverable: "Signed DQA/LQAS audit report & corrective action plan",
      readinessPct: 60,
    },
  ];
}

export interface ComputedLineItem extends RolloutLineItem {
  totalUsd: number;
  totalLocal: number;
}

export interface RolloutBudgetSummary {
  totalChws: number;
  computedItems: ComputedLineItem[];
  categoryTotalsUsd: Record<BudgetCategory, number>;
  categoryTotalsLocal: Record<BudgetCategory, number>;
  capexTotalUsd: number;
  opexTotalUsd: number;
  trainingTotalUsd: number;
  subtotalUsd: number;
  contingencyUsd: number;
  grandTotalUsd: number;
  grandTotalLocal: number;
  costPerFacilityUsd: number;
  costPerFacilityLocal: number;
  costPerChwUsd: number;
  costPerDistrictUsd: number;
}

export function computeRolloutBudget(
  params: RolloutParameters,
  items: RolloutLineItem[],
): RolloutBudgetSummary {
  const totalChws = Math.round(params.facilitiesCount * params.chwsPerFacility);
  const fx = params.exchangeRateToUsd > 0 ? params.exchangeRateToUsd : 1;
  const months = Math.max(1, params.rolloutMonths);

  const categoryTotalsUsd: Record<BudgetCategory, number> = {
    server_hosting_capex: 0,
    hardware_field_capex: 0,
    connectivity_opex: 0,
    training_supervision_me: 0,
  };

  const computedItems: ComputedLineItem[] = items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const unit = Math.max(0, Number(item.unitCostUsd) || 0);
    const totalUsd = Number((qty * unit * (item.monthsMultiplier ? months : 1)).toFixed(2));
    const totalLocal = Number((totalUsd * fx).toFixed(2));
    categoryTotalsUsd[item.category] = Number((categoryTotalsUsd[item.category] + totalUsd).toFixed(2));
    return { ...item, totalUsd, totalLocal };
  });

  const categoryTotalsLocal: Record<BudgetCategory, number> = {
    server_hosting_capex: Number((categoryTotalsUsd.server_hosting_capex * fx).toFixed(2)),
    hardware_field_capex: Number((categoryTotalsUsd.hardware_field_capex * fx).toFixed(2)),
    connectivity_opex: Number((categoryTotalsUsd.connectivity_opex * fx).toFixed(2)),
    training_supervision_me: Number((categoryTotalsUsd.training_supervision_me * fx).toFixed(2)),
  };

  const capexTotalUsd = Number(
    (categoryTotalsUsd.server_hosting_capex + categoryTotalsUsd.hardware_field_capex).toFixed(2),
  );
  const opexTotalUsd = categoryTotalsUsd.connectivity_opex;
  const trainingTotalUsd = categoryTotalsUsd.training_supervision_me;
  const subtotalUsd = Number((capexTotalUsd + opexTotalUsd + trainingTotalUsd).toFixed(2));
  const contingencyUsd = Number((subtotalUsd * (Math.max(0, params.contingencyPct) / 100)).toFixed(2));
  const grandTotalUsd = Number((subtotalUsd + contingencyUsd).toFixed(2));
  const grandTotalLocal = Number((grandTotalUsd * fx).toFixed(2));

  const facilities = Math.max(1, params.facilitiesCount);
  const districts = Math.max(1, params.districtsCount);
  const chwsDivisor = Math.max(1, totalChws);

  return {
    totalChws,
    computedItems,
    categoryTotalsUsd,
    categoryTotalsLocal,
    capexTotalUsd,
    opexTotalUsd,
    trainingTotalUsd,
    subtotalUsd,
    contingencyUsd,
    grandTotalUsd,
    grandTotalLocal,
    costPerFacilityUsd: Number((grandTotalUsd / facilities).toFixed(2)),
    costPerFacilityLocal: Number((grandTotalLocal / facilities).toFixed(2)),
    costPerChwUsd: Number((grandTotalUsd / chwsDivisor).toFixed(2)),
    costPerDistrictUsd: Number((grandTotalUsd / districts).toFixed(2)),
  };
}
