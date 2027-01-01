import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "@e965/xlsx";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Tooltip as RechartsTooltip,
} from "recharts";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TrafficLightBadge } from "@/components/TrafficLightBadge";
import { GeoCascadeFilter } from "@/components/GeoCascadeFilter";
import {
  computeVerificationFactor,
  computeMultiSiteVfSummary,
  computeCommodityCrossCheck,
  computeConsistencyOverTime,
  computeSystemDomainScores,
  computeDeskReviewOutliers,
  computeRelatedIndicatorRatio,
  computePpsClusterSample,
  DEFAULT_DQA_CONFIG,
  DEFAULT_SYSTEM_DOMAINS,
  type DqaConfig,
  type DqaScoringRubric,
  type SiteVerificationInput,
  type DeskReviewPoint,
} from "@shared/dqaEngine";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  SlidersHorizontal,
  Layers,
  Activity,
  ListChecks,
  History,
  Save,
  AlertTriangle,
} from "lucide-react";

interface ActionPlanRow {
  id: string;
  siteName: string;
  weakness: string;
  rootCause: string;
  action: string;
  responsible: string;
  deadline: string;
  status: "open" | "in_progress" | "completed";
}

export default function DqaWorkspace() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: facilities = [] } = useQuery<any[]>({ queryKey: ["/api/facilities"] });
  const { data: districts = [] } = useQuery<any[]>({ queryKey: ["/api/districts"] });
  const { data: dqaList = [], isLoading } = useQuery<any[]>({ queryKey: ["/api/dqa"] });

  const districtProvinceMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of districts) m.set(Number(d.id), Number(d.provinceId));
    return m;
  }, [districts]);

  const facilityMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const f of facilities) m.set(Number(f.id), f.name);
    return m;
  }, [facilities]);

  // ─── Location Cascade Scope (Province → District → Facility → Community → Village) ─
  const [geoProvinceId, setGeoProvinceId] = useState<number | null>(null);
  const [geoDistrictId, setGeoDistrictId] = useState<number | null>(null);
  const [geoFacilityId, setGeoFacilityId] = useState<number | null>(null);
  const [geoCommunityId, setGeoCommunityId] = useState<number | null>(null);
  const [geoVillageId, setGeoVillageId] = useState<number | null>(null);

  const scopedFacilities = useMemo(() => {
    let list = facilities;
    if (geoFacilityId) return list.filter((f) => Number(f.id) === geoFacilityId);
    if (geoDistrictId) return list.filter((f) => Number(f.districtId) === geoDistrictId);
    if (geoProvinceId) {
      return list.filter((f) => {
        const provId = f.provinceId ?? districtProvinceMap.get(Number(f.districtId));
        return Number(provId) === geoProvinceId;
      });
    }
    return list;
  }, [facilities, districtProvinceMap, geoProvinceId, geoDistrictId, geoFacilityId]);

  const filteredDqaList = useMemo(() => {
    if (!geoFacilityId && !geoDistrictId && !geoProvinceId) return dqaList;
    const allowedIds = new Set(scopedFacilities.map((f) => Number(f.id)));
    return dqaList.filter((d: any) => allowedIds.has(Number(d.facilityId)));
  }, [dqaList, scopedFacilities, geoFacilityId, geoDistrictId, geoProvinceId]);

  // ─── Mode & Configurable Assessment Settings ──────────────────────────────
  const [mode, setMode] = useState<"single" | "multi">("multi");
  const [config, setConfig] = useState<DqaConfig>(DEFAULT_DQA_CONFIG);
  const [frameworkFilter, setFrameworkFilter] = useState<"measure_rdqa" | "who_cbdqr">("who_cbdqr");
  const [assessmentPeriod, setAssessmentPeriod] = useState("2026-Q4");
  const [indicator, setIndicator] = useState("Penta3");

  // ─── Part 1: Single & Multi-Site Verification Rows ────────────────────────
  const [sites, setSites] = useState<SiteVerificationInput[]>([
    {
      siteId: "site-1",
      siteName: "Central Health Centre",
      level: "facility",
      indicator: "Penta3",
      period: "2026-Q4",
      recounted: 245,
      reported: 250,
      dhis2Reported: 250,
      docsAvailable: true,
      docsComplete: true,
      docsInPeriod: true,
      stockOpening: 120,
      stockReceived: 200,
      stockClosing: 70,
      priorMonth1: 240,
      priorMonth2: 248,
      priorMonth3: 242,
      reportsExpected: 3,
      reportsReceived: 3,
      reportsOnTime: 3,
      reportsComplete: 3,
    },
    {
      siteId: "site-2",
      siteName: "Northern Rural Clinic",
      level: "facility",
      indicator: "Penta3",
      period: "2026-Q4",
      recounted: 142,
      reported: 185,
      dhis2Reported: 185,
      docsAvailable: true,
      docsComplete: false,
      docsInPeriod: true,
      stockOpening: 90,
      stockReceived: 120,
      stockClosing: 60,
      priorMonth1: 155,
      priorMonth2: 160,
      priorMonth3: 150,
      reportsExpected: 3,
      reportsReceived: 3,
      reportsOnTime: 2,
      reportsComplete: 2,
    },
    {
      siteId: "site-3",
      siteName: "Eastern Outreach CHW Team",
      level: "chw",
      indicator: "Penta3",
      period: "2026-Q4",
      recounted: 92,
      reported: 76,
      dhis2Reported: 76,
      docsAvailable: true,
      docsComplete: true,
      docsInPeriod: true,
      stockOpening: 60,
      stockReceived: 80,
      stockClosing: 45,
      priorMonth1: 78,
      priorMonth2: 81,
      priorMonth3: 75,
      reportsExpected: 3,
      reportsReceived: 2,
      reportsOnTime: 2,
      reportsComplete: 2,
    },
  ]);

  const activeSites = useMemo(() => (mode === "single" ? sites.slice(0, 1) : sites), [mode, sites]);
  const vfSummary = useMemo(() => computeMultiSiteVfSummary(activeSites, config), [activeSites, config]);

  const updateSite = (siteId: string, patch: Partial<SiteVerificationInput>) => {
    setSites((prev) => prev.map((s) => (s.siteId === siteId ? { ...s, ...patch } : s)));
  };

  const addSiteRow = () => {
    const nextIdx = sites.length + 1;
    const fac = facilities[nextIdx - 1];
    setSites((prev) => [
      ...prev,
      {
        siteId: `site-${Date.now()}`,
        siteName: fac?.name || `Service Delivery Point ${nextIdx}`,
        level: "facility",
        indicator,
        period: assessmentPeriod,
        recounted: 100,
        reported: 100,
        dhis2Reported: 100,
        docsAvailable: true,
        docsComplete: true,
        docsInPeriod: true,
        reportsExpected: 3,
        reportsReceived: 3,
        reportsOnTime: 3,
        reportsComplete: 3,
      },
    ]);
  };

  const removeSiteRow = (siteId: string) => {
    setSites((prev) => (prev.length > 1 ? prev.filter((s) => s.siteId !== siteId) : prev));
  };

  // ─── Part 2: System Assessment Domains & Answers ──────────────────────────
  const activeDomains = useMemo(
    () =>
      DEFAULT_SYSTEM_DOMAINS.filter(
        (d) => d.framework === "both" || d.framework === frameworkFilter,
      ),
    [frameworkFilter],
  );

  const [answers, setAnswers] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    DEFAULT_SYSTEM_DOMAINS.forEach((d) =>
      d.questions.forEach((q, idx) => {
        init[q.id] = idx % 3 === 0 ? 3 : 2;
      }),
    );
    return init;
  });

  const systemScores = useMemo(
    () => computeSystemDomainScores(activeDomains, answers, config.rubric),
    [activeDomains, answers, config.rubric],
  );

  // ─── Part 3: WHO Module 2 Discrete Desk Review ────────────────────────────
  const [deskSeries, setDeskSeries] = useState<DeskReviewPoint[]>([
    { period: "2026-01", value: 420 },
    { period: "2026-02", value: 435 },
    { period: "2026-03", value: 418 },
    { period: "2026-04", value: 442 },
    { period: "2026-05", value: 430 },
    { period: "2026-06", value: 785 }, // outlier demo
  ]);
  const [penta1Total, setPenta1Total] = useState(520);
  const [penta3Total, setPenta3Total] = useState(465);
  const [surveyCoveragePct, setSurveyCoveragePct] = useState(82);
  const [adminCoveragePct, setAdminCoveragePct] = useState(94);

  const deskOutliers = useMemo(() => computeDeskReviewOutliers(deskSeries), [deskSeries]);
  const pentaRatio = useMemo(() => computeRelatedIndicatorRatio(penta1Total, penta3Total, 1.0, 1.15), [penta1Total, penta3Total]);
  const externalGap = Number((adminCoveragePct - surveyCoveragePct).toFixed(1));

  // ─── Part 4: Two-Stage PPS Cluster Sampling & Action Plan ─────────────────
  const [ppsSampleSize, setPpsSampleSize] = useState(4);
  const [ppsSeed, setPpsSeed] = useState(0.37);
  const ppsCandidates = useMemo(() => {
    if (scopedFacilities.length > 0) {
      return scopedFacilities.slice(0, 40).map((f) => ({
        id: String(f.id),
        name: f.name,
        population: Number(f.catchmentPopulation || f.targetPopulation || 4500),
      }));
    }
    return [
      { id: "hf-1", name: "Central District Hospital", population: 24000 },
      { id: "hf-2", name: "Northern Health Centre", population: 12500 },
      { id: "hf-3", name: "Eastern Rural Clinic", population: 8200 },
      { id: "hf-4", name: "Southern River Post", population: 6400 },
      { id: "hf-5", name: "Western Peri-Urban Clinic", population: 18900 },
      { id: "hf-6", name: "Highlands Outreach Hub", population: 9100 },
    ];
  }, [scopedFacilities]);

  const ppsResult = useMemo(
    () => computePpsClusterSample(ppsCandidates, ppsSampleSize, ppsSeed),
    [ppsCandidates, ppsSampleSize, ppsSeed],
  );

  const [actionPlan, setActionPlan] = useState<ActionPlanRow[]>([
    {
      id: "ap-1",
      siteName: "Northern Rural Clinic",
      weakness: "Over-reporting of Penta3 doses (VF = 0.77)",
      rootCause: "Outreach tally sheets double-counted with fixed-post register",
      action: "Re-train EPI focal point on single-entry tally reconciliation & monthly pre-submission audit",
      responsible: "District M&E Officer",
      deadline: "2026-11-30",
      status: "in_progress",
    },
  ]);

  // ─── Save to PostgreSQL (/api/dqa) ────────────────────────────────────────
  const saveDqaMutation = useMutation({
    mutationFn: async () => {
      const targetSite = activeSites[0];
      const fid = Number(geoFacilityId) || Number(scopedFacilities[0]?.id) || Number(facilities[0]?.id) || 1;
      return await apiRequest("POST", "/api/dqa", {
        facilityId: fid,
        assessmentPeriod: assessmentPeriod.trim(),
        antigen: indicator.trim(),
        recountedRegisterDoses: Math.round(vfSummary.totalRecounted),
        facilityReportedDoses: Math.round(vfSummary.totalReported),
        districtDhis2Doses: vfSummary.totalDhis2 > 0 ? Math.round(vfSummary.totalDhis2) : null,
        qualityIndexScore: systemScores.overallQualityIndex,
        timelinessPercent: vfSummary.avgReportingTimelinessPct ?? 90,
        completenessPercent: vfSummary.avgReportingCompletenessPct ?? 95,
        findings: `${mode === "multi" ? `Multi-site (${vfSummary.totalSites} sites)` : `Single-site (${targetSite?.siteName})`}: Volume-weighted VF=${vfSummary.volumeWeightedVf}, Accurate=${vfSummary.pctAccurate}%, Underreported=${vfSummary.pctUnderreported}%, Overreported=${vfSummary.pctOverreported}%.`,
        correctiveActions: actionPlan.map((a) => `[${a.siteName}] ${a.action}`).join(" | ") || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dqa"] });
      toast({
        title: "DQA Assessment Saved",
        description: `Saved VF ${vfSummary.volumeWeightedVf} & Quality Index ${systemScores.overallQualityIndex}% to VaxPlan database.`,
      });
    },
    onError: (err: any) => {
      toast({ title: "Could not save DQA", description: err.message, variant: "destructive" });
    },
  });

  // ─── Multi-Sheet Excel Export (.xlsx) ─────────────────────────────────────
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const summarySheet = XLSX.utils.aoa_to_sheet([
      ["WHO DQA / MEASURE RDQA / CB-DQR Executive Summary"],
      ["Assessment Mode", mode.toUpperCase()],
      ["Period", assessmentPeriod],
      ["Primary Indicator", indicator],
      ["Acceptable VF Band (%)", `${config.vfMinAcceptablePct}% - ${config.vfMaxAcceptablePct}%`],
      ["Total Sites Assessed", vfSummary.totalSites],
      ["Volume-Weighted VF", vfSummary.volumeWeightedVf],
      ["Mean VF", vfSummary.meanVf],
      ["Mean Absolute Deviation Score (%)", vfSummary.meanAbsDeviationScore],
      ["% Accurate Sites", vfSummary.pctAccurate],
      ["% Underreporting Sites", vfSummary.pctUnderreported],
      ["% Overreporting Sites", vfSummary.pctOverreported],
      ["System Assessment Quality Index (%)", systemScores.overallQualityIndex],
    ]);
    XLSX.utils.book_append_sheet(wb, summarySheet, "Executive Summary");

    const verifRows = [
      ["Site Name", "Level", "Indicator", "Period", "Recounted", "Reported", "DHIS2", "VF", "Accuracy (%)", "Status"],
      ...activeSites.map((s) => {
        const res = computeVerificationFactor(s.recounted, s.reported, config);
        return [s.siteName, s.level, s.indicator, s.period, s.recounted, s.reported, s.dhis2Reported ?? "", res.vf ?? "", res.accuracyPct ?? "", res.status];
      }),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(verifRows), "Part 1 - Verification");

    const sysRows = [
      ["Domain", "Score (%)", "Answered", "Total Questions"],
      ...systemScores.domainScores.map((d) => [d.name, d.scorePct, d.answered, d.total]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sysRows), "Part 2 - System Assessment");

    const actionRows = [
      ["Site", "Weakness", "Root Cause", "Corrective Action", "Responsible", "Deadline", "Status"],
      ...actionPlan.map((a) => [a.siteName, a.weakness, a.rootCause, a.action, a.responsible, a.deadline, a.status]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(actionRows), "Improvement Action Plan");

    XLSX.writeFile(wb, `VaxPlan_DQA_${assessmentPeriod}_${indicator}.xlsx`);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
              <ClipboardCheck className="h-7 w-7 text-primary" />
              WHO DQA / RDQA &amp; CB-DQR Intelligence Suite
            </h1>
            <Badge variant="secondary">WHO Modules 1–4 + MEASURE RDQA</Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Configurable Single-Site and Multi-Site/Multi-Level Data Quality Assurance: Verification Factors, Commodity Cross-Checks, System Assessment Radar, WHO Module 2 Desk Review, and PPS Sampling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-muted/40 p-1">
            <Button
              size="sm"
              variant={mode === "single" ? "default" : "ghost"}
              onClick={() => setMode("single")}
              className="h-8 text-xs"
            >
              Single-Site Mode
            </Button>
            <Button
              size="sm"
              variant={mode === "multi" ? "default" : "ghost"}
              onClick={() => setMode("multi")}
              className="h-8 text-xs"
            >
              Multi-Site / Multi-Level
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={handleExportExcel} className="gap-1.5">
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel (.xlsx)
          </Button>
        </div>
      </div>

      {/* Location Cascade Bar (Province → District → Facility → Community → Village) */}
      <Card>
        <CardContent className="p-4">
          <GeoCascadeFilter
            provinceId={geoProvinceId}
            districtId={geoDistrictId}
            facilityId={geoFacilityId}
            communityId={geoCommunityId}
            villageId={geoVillageId}
            onProvinceChange={(id) => {
              setGeoProvinceId(id);
              setGeoDistrictId(null);
              setGeoFacilityId(null);
              setGeoCommunityId(null);
              setGeoVillageId(null);
            }}
            onDistrictChange={(id) => {
              setGeoDistrictId(id);
              setGeoFacilityId(null);
              setGeoCommunityId(null);
              setGeoVillageId(null);
            }}
            onFacilityChange={(id) => {
              setGeoFacilityId(id);
              setGeoCommunityId(null);
              setGeoVillageId(null);
            }}
            onCommunityChange={(id) => {
              setGeoCommunityId(id);
              setGeoVillageId(null);
            }}
            onVillageChange={setGeoVillageId}
            showFacility
            showCommunity
            showVillage
            strictCascade
            testIdPrefix="dqa-geo"
          />
        </CardContent>
      </Card>

      {/* Configurable Global Bar */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div className="space-y-1">
            <Label className="text-xs">Assessment Period</Label>
            <Input value={assessmentPeriod} onChange={(e) => setAssessmentPeriod(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Primary Indicator / Antigen</Label>
            <Input value={indicator} onChange={(e) => setIndicator(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Acceptable VF Min (%)</Label>
            <Input
              type="number"
              value={config.vfMinAcceptablePct}
              onChange={(e) => setConfig({ ...config, vfMinAcceptablePct: Number(e.target.value) || 90 })}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Acceptable VF Max (%)</Label>
            <Input
              type="number"
              value={config.vfMaxAcceptablePct}
              onChange={(e) => setConfig({ ...config, vfMaxAcceptablePct: Number(e.target.value) || 110 })}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">System Scoring Rubric</Label>
            <Select
              value={config.rubric}
              onValueChange={(v) => setConfig({ ...config, rubric: v as DqaScoringRubric })}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="measure_1_3">MEASURE RDQA (1–3)</SelectItem>
                <SelectItem value="who_cbdqr_0_2">WHO CB-DQR (0–2)</SelectItem>
                <SelectItem value="who_dqs_0_100">WHO DQS (0–100%)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Domain Framework</Label>
            <Select
              value={frameworkFilter}
              onValueChange={(v) => setFrameworkFilter(v as "measure_rdqa" | "who_cbdqr")}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="who_cbdqr">WHO CB-DQR (8 Domains)</SelectItem>
                <SelectItem value="measure_rdqa">MEASURE RDQA (6 Domains)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Executive KPI Strip with Universal Traffic Lights */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Volume-Weighted VF</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-2">
              {vfSummary.volumeWeightedVf}
              <TrafficLightBadge value={vfSummary.volumeWeightedVf * 100} mode="dqa_accuracy" />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Mean VF: {vfSummary.meanVf} · {vfSummary.totalSites} site(s)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">% Accurate Sites</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={vfSummary.pctAccurate} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Under: {vfSummary.pctUnderreported}% · Over: {vfSummary.pctOverreported}%
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Abs Deviation Quality</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={vfSummary.meanAbsDeviationScore} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Formula: 1 − |1 − VF|
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">System Quality Index</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={systemScores.overallQualityIndex} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Across {systemScores.domainScores.length} functional domains
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Reporting Performance</CardDescription>
            <CardTitle className="text-xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={vfSummary.avgReportingCompletenessPct ?? 0} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Timeliness: {vfSummary.avgReportingTimelinessPct ?? 0}%
          </CardContent>
        </Card>
      </div>

      {/* 5 Integrated DQA Workspace Tabs */}
      <Tabs defaultValue="verification" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="verification" className="gap-1.5">
            <Layers className="h-4 w-4" />
            1. Data Verification &amp; Cross-Checks
          </TabsTrigger>
          <TabsTrigger value="system" className="gap-1.5">
            <SlidersHorizontal className="h-4 w-4" />
            2. System Assessment &amp; Radar
          </TabsTrigger>
          <TabsTrigger value="desk" className="gap-1.5">
            <Activity className="h-4 w-4" />
            3. WHO Module 2 Desk Review
          </TabsTrigger>
          <TabsTrigger value="pps" className="gap-1.5">
            <ListChecks className="h-4 w-4" />
            4. PPS Sampling &amp; Action Plan
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5">
            <History className="h-4 w-4" />
            5. Saved DQA History ({dqaList.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Data Verification */}
        <TabsContent value="verification" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">
                  {mode === "multi" ? "Multi-Site / Multi-Level Verification Matrix" : "Single-Site Routine Verification"}
                </CardTitle>
                <CardDescription>
                  Compare Primary Register Recounts vs Facility Reported vs DHIS2, Commodity Stock Reconciliation d/(a+b−c), and 3-Month Consistency.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {mode === "multi" && (
                  <Button size="sm" variant="outline" onClick={addSiteRow} className="gap-1">
                    <Plus className="h-4 w-4" />
                    Add Site / Level
                  </Button>
                )}
                <Button size="sm" onClick={() => saveDqaMutation.mutate()} disabled={saveDqaMutation.isPending} className="gap-1.5">
                  <Save className="h-4 w-4" />
                  {saveDqaMutation.isPending ? "Saving..." : "Save Assessment to DB"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-2">Site / Unit Name</th>
                    <th className="py-2 px-2">Level</th>
                    <th className="py-2 px-2 text-right">Recounted</th>
                    <th className="py-2 px-2 text-right">Reported</th>
                    <th className="py-2 px-2 text-right">DHIS2</th>
                    <th className="py-2 px-2 text-center">VF / Accuracy</th>
                    <th className="py-2 px-2 text-center">Commodity Cross-Check</th>
                    <th className="py-2 px-2 text-center">3-Mo Consistency</th>
                    {mode === "multi" && <th className="py-2 pl-2 w-8" />}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {activeSites.map((s) => {
                    const vf = computeVerificationFactor(s.recounted, s.reported, config);
                    const cc =
                      s.stockOpening != null && s.stockReceived != null && s.stockClosing != null
                        ? computeCommodityCrossCheck(s.recounted, s.stockOpening, s.stockReceived, s.stockClosing)
                        : null;
                    const ct = computeConsistencyOverTime(s.recounted, [s.priorMonth1, s.priorMonth2, s.priorMonth3]);
                    return (
                      <tr key={s.siteId} className="hover:bg-muted/30">
                        <td className="py-2 pr-2">
                          <Input
                            value={s.siteName}
                            onChange={(e) => updateSite(s.siteId, { siteName: e.target.value })}
                            className="h-8 text-xs font-medium min-w-[160px]"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Select
                            value={s.level}
                            onValueChange={(v) => updateSite(s.siteId, { level: v as SiteVerificationInput["level"] })}
                          >
                            <SelectTrigger className="h-8 text-xs w-28">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="chw">CHW</SelectItem>
                              <SelectItem value="facility">Facility</SelectItem>
                              <SelectItem value="district">District</SelectItem>
                              <SelectItem value="province">Province</SelectItem>
                              <SelectItem value="national">National</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            min={0}
                            value={s.recounted}
                            onChange={(e) => updateSite(s.siteId, { recounted: Number(e.target.value) || 0 })}
                            className="h-8 w-20 text-right text-xs"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            min={0}
                            value={s.reported}
                            onChange={(e) => updateSite(s.siteId, { reported: Number(e.target.value) || 0 })}
                            className="h-8 w-20 text-right text-xs"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            min={0}
                            value={s.dhis2Reported ?? ""}
                            onChange={(e) =>
                              updateSite(s.siteId, {
                                dhis2Reported: e.target.value === "" ? null : Number(e.target.value),
                              })
                            }
                            className="h-8 w-20 text-right text-xs"
                          />
                        </td>
                        <td className="py-2 px-2 text-center">
                          <div className="flex flex-col items-center gap-0.5">
                            <TrafficLightBadge value={vf.accuracyPct ?? 0} mode="dqa_accuracy" />
                            <span className="text-[10px] text-muted-foreground">
                              VF {vf.vf ?? "—"} ({vf.status})
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center">
                          {cc && cc.ratioPct != null ? (
                            <TrafficLightBadge value={cc.ratioPct} mode="dqa_accuracy" />
                          ) : (
                            <span className="text-xs text-muted-foreground">N/A</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center">
                          {ct.ratioPct != null ? (
                            <Badge
                              variant={
                                ct.flag === "consistent"
                                  ? "secondary"
                                  : ct.flag === "moderate_shift"
                                    ? "outline"
                                    : "destructive"
                              }
                              className="text-[10px]"
                            >
                              {ct.ratioPct}% vs 3-mo avg
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        {mode === "multi" && (
                          <td className="py-2 pl-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => removeSiteRow(s.siteId)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {geoFacilityId && (
                <div className="mt-4 pt-3 border-t text-xs text-muted-foreground">
                  Saving DQA record linked to: <strong>{facilityMap.get(geoFacilityId) || `Facility #${geoFacilityId}`}</strong>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: System Assessment & Radar */}
        <TabsContent value="system" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle className="text-lg">Functional System Assessment Checklist</CardTitle>
              <CardDescription>
                Score each criterion using {config.rubric === "measure_1_3" ? "MEASURE 1=No, 2=Partly, 3=Yes" : config.rubric === "who_cbdqr_0_2" ? "WHO CB-DQR 0=No, 1=Partly, 2=Yes" : "WHO DQS 0–100%"}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 max-h-[600px] overflow-y-auto pr-2">
              {activeDomains.map((dom) => {
                const domScore = systemScores.domainScores.find((d) => d.domainId === dom.id);
                return (
                  <div key={dom.id} className="rounded-lg border p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">{dom.name}</h3>
                      <TrafficLightBadge value={domScore?.scorePct ?? 0} />
                    </div>
                    {dom.questions.map((q) => (
                      <div key={q.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs border-t pt-2">
                        <span className="text-muted-foreground flex-1">{q.text}</span>
                        {config.rubric === "who_dqs_0_100" ? (
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            value={answers[q.id] ?? 80}
                            onChange={(e) => setAnswers({ ...answers, [q.id]: Number(e.target.value) || 0 })}
                            className="h-7 w-20 text-right text-xs"
                          />
                        ) : (
                          <div className="inline-flex gap-1">
                            {(config.rubric === "measure_1_3"
                              ? [
                                  { v: 1, label: "1 No" },
                                  { v: 2, label: "2 Partly" },
                                  { v: 3, label: "3 Yes" },
                                ]
                              : [
                                  { v: 0, label: "0 No" },
                                  { v: 1, label: "1 Partly" },
                                  { v: 2, label: "2 Yes" },
                                ]
                            ).map((opt) => (
                              <Button
                                key={opt.v}
                                type="button"
                                size="sm"
                                variant={answers[q.id] === opt.v ? "default" : "outline"}
                                className="h-7 px-2 text-[11px]"
                                onClick={() => setAnswers({ ...answers, [q.id]: opt.v })}
                              >
                                {opt.label}
                              </Button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="text-lg">System Strength Spider / Radar Chart</CardTitle>
              <CardDescription>Overall Quality Index: {systemScores.overallQualityIndex}%</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={systemScores.domainScores}>
                    <PolarGrid />
                    <PolarAngleAxis dataKey="shortName" tick={{ fontSize: 11 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 10 }} />
                    <Radar name="Score (%)" dataKey="scorePct" stroke="#2563eb" fill="#3b82f6" fillOpacity={0.35} />
                    <RechartsTooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 border-t pt-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Domain Traffic-Light Heat Map</p>
                <div className="grid grid-cols-2 gap-2">
                  {systemScores.domainScores.map((d) => (
                    <div key={d.domainId} className="flex items-center justify-between rounded border px-2.5 py-1.5 text-xs">
                      <span className="truncate pr-2">{d.shortName}</span>
                      <TrafficLightBadge value={d.scorePct} />
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: WHO Module 2 Discrete Desk Review */}
        <TabsContent value="desk" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Statistical Outlier Detection (±2SD / ±3SD &amp; Modified Z-Score)</CardTitle>
              <CardDescription>
                Mean: {deskOutliers.mean} · SD: {deskOutliers.sd} · Median: {deskOutliers.median} · Extreme Outliers: {deskOutliers.extremeCount}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {deskOutliers.points.map((pt, idx) => (
                <div key={pt.period} className="flex items-center justify-between gap-2 text-xs border-b pb-2">
                  <Input
                    value={pt.period}
                    onChange={(e) =>
                      setDeskSeries((prev) => prev.map((r, i) => (i === idx ? { ...r, period: e.target.value } : r)))
                    }
                    className="h-7 w-24 text-xs"
                  />
                  <Input
                    type="number"
                    value={pt.value}
                    onChange={(e) =>
                      setDeskSeries((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, value: Number(e.target.value) || 0 } : r)),
                      )
                    }
                    className="h-7 w-24 text-right text-xs"
                  />
                  <span className="font-mono text-muted-foreground">Z={pt.zScore} · ModZ={pt.modifiedZScore}</span>
                  <Badge
                    variant={
                      pt.outlierLevel === "none"
                        ? "secondary"
                        : pt.outlierLevel === "moderate_2sd"
                          ? "outline"
                          : "destructive"
                    }
                    className="text-[10px]"
                  >
                    {pt.outlierLevel === "none"
                      ? "Normal"
                      : pt.outlierLevel === "moderate_2sd"
                        ? "Moderate (±2SD)"
                        : "Extreme Outlier"}
                  </Badge>
                </div>
              ))}
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setDeskSeries((prev) => [...prev, { period: `2026-0${prev.length + 1}`, value: Math.round(deskOutliers.mean || 400) }])
                }
                className="gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Period
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Internal Consistency &amp; External Survey Comparison</CardTitle>
              <CardDescription>
                WHO Module 2 related-indicator ratios (Penta1 vs Penta3) and DHS/MICS external benchmark check.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border p-3 space-y-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Related Indicators: Penta1 vs Penta3</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Penta1 Doses</Label>
                    <Input type="number" value={penta1Total} onChange={(e) => setPenta1Total(Number(e.target.value) || 0)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Penta3 Doses</Label>
                    <Input type="number" value={penta3Total} onChange={(e) => setPenta3Total(Number(e.target.value) || 0)} className="h-8 text-xs" />
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span>Ratio: <strong>{pentaRatio.ratio ?? "—"}</strong> · Dropout: <strong>{pentaRatio.dropoutPct ?? "—"}%</strong></span>
                  <Badge variant={pentaRatio.consistent ? "secondary" : "destructive"}>
                    {pentaRatio.consistent ? "Internally Consistent" : "Consistency Warning"}
                  </Badge>
                </div>
              </div>

              <div className="rounded-lg border p-3 space-y-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">External Comparison (Admin vs DHS/MICS Survey)</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Admin Coverage (%)</Label>
                    <Input type="number" value={adminCoveragePct} onChange={(e) => setAdminCoveragePct(Number(e.target.value) || 0)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">DHS / MICS Survey (%)</Label>
                    <Input type="number" value={surveyCoveragePct} onChange={(e) => setSurveyCoveragePct(Number(e.target.value) || 0)} className="h-8 text-xs" />
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span>Discrepancy: <strong>{externalGap > 0 ? `+${externalGap}%` : `${externalGap}%`}</strong></span>
                  <Badge variant={Math.abs(externalGap) <= 10 ? "secondary" : "destructive"}>
                    {Math.abs(externalGap) <= 10 ? "Aligned (≤10pp)" : "Denominator / Reporting Bias (>10pp)"}
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: PPS Sampling & Action Plan */}
        <TabsContent value="pps" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="text-lg">Two-Stage PPS Cluster Sampling Calculator</CardTitle>
              <CardDescription>
                Probability Proportional to Size site selection from your active tenant facilities.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Sites to Sample (m)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={ppsCandidates.length}
                    value={ppsSampleSize}
                    onChange={(e) => setPpsSampleSize(Math.max(1, Number(e.target.value) || 1))}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Random Start Seed (0–1)</Label>
                  <Input
                    type="number"
                    step="0.05"
                    min={0.01}
                    max={0.99}
                    value={ppsSeed}
                    onChange={(e) => setPpsSeed(Number(e.target.value) || 0.37)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="text-xs text-muted-foreground bg-muted/40 rounded p-2.5 flex justify-between">
                <span>Total Pop: <strong>{ppsResult.totalPopulation.toLocaleString()}</strong></span>
                <span>SI: <strong>{ppsResult.samplingInterval.toLocaleString()}</strong></span>
                <span>Start: <strong>{ppsResult.randomStart}</strong></span>
              </div>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {ppsResult.selected.map((s, idx) => (
                  <div key={s.id} className="flex items-center justify-between text-xs border rounded px-2.5 py-1.5">
                    <span className="font-medium">
                      #{idx + 1} {s.name}
                    </span>
                    <span className="text-muted-foreground">
                      Pop {s.population.toLocaleString()} ({s.selectionProbabilityPct}%)
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Data Quality Improvement Action Plan</CardTitle>
                <CardDescription>Track root causes and corrective actions per site.</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setActionPlan((prev) => [
                    ...prev,
                    {
                      id: `ap-${Date.now()}`,
                      siteName: activeSites[0]?.siteName || "District",
                      weakness: "Identify specific data quality gap",
                      rootCause: "Root cause",
                      action: "Corrective measure",
                      responsible: "District EPI / M&E Officer",
                      deadline: "2026-12-31",
                      status: "open",
                    },
                  ])
                }
                className="gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Action
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {actionPlan.map((row) => (
                <div key={row.id} className="rounded-lg border p-3 space-y-2 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Input
                      value={row.siteName}
                      onChange={(e) => setActionPlan((p) => p.map((r) => (r.id === row.id ? { ...r, siteName: e.target.value } : r)))}
                      placeholder="Site / District"
                      className="h-7 text-xs font-semibold"
                    />
                    <Input
                      value={row.responsible}
                      onChange={(e) => setActionPlan((p) => p.map((r) => (r.id === row.id ? { ...r, responsible: e.target.value } : r)))}
                      placeholder="Responsible Officer"
                      className="h-7 text-xs"
                    />
                    <Input
                      type="date"
                      value={row.deadline}
                      onChange={(e) => setActionPlan((p) => p.map((r) => (r.id === row.id ? { ...r, deadline: e.target.value } : r)))}
                      className="h-7 text-xs"
                    />
                  </div>
                  <Input
                    value={row.weakness}
                    onChange={(e) => setActionPlan((p) => p.map((r) => (r.id === row.id ? { ...r, weakness: e.target.value } : r)))}
                    placeholder="Weakness identified"
                    className="h-7 text-xs"
                  />
                  <Input
                    value={row.action}
                    onChange={(e) => setActionPlan((p) => p.map((r) => (r.id === row.id ? { ...r, action: e.target.value } : r)))}
                    placeholder="Corrective action"
                    className="h-7 text-xs"
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: Saved History */}
        <TabsContent value="history">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Saved Tenant DQA Assessments</CardTitle>
              <CardDescription>Historical WHO DQA records persisted in PostgreSQL.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {isLoading ? (
                <p className="text-sm text-muted-foreground py-6 text-center">Loading saved DQA assessments...</p>
              ) : dqaList.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  No DQA assessments saved yet. Complete Part 1 &amp; 2 and click "Save Assessment to DB".
                </p>
              ) : (
                <table className="w-full text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="py-2 pr-3">Period</th>
                      <th className="py-2 px-2">Facility</th>
                      <th className="py-2 px-2">Antigen</th>
                      <th className="py-2 px-2 text-right">Recounted / Reported</th>
                      <th className="py-2 px-2 text-center">Accuracy (VF)</th>
                      <th className="py-2 px-2 text-center">Quality Index</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredDqaList.map((d: any) => (
                      <tr key={d.id} className="hover:bg-muted/30">
                        <td className="py-2 pr-3 font-medium">{d.assessmentPeriod}</td>
                        <td className="py-2 px-2">{facilityMap.get(Number(d.facilityId)) || `Facility #${d.facilityId}`}</td>
                        <td className="py-2 px-2">{d.antigen}</td>
                        <td className="py-2 px-2 text-right font-mono">
                          {d.recountedRegisterDoses} / {d.facilityReportedDoses}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <TrafficLightBadge value={Number(d.accuracyRatioPercent) || 0} mode="dqa_accuracy" />
                        </td>
                        <td className="py-2 px-2 text-center">
                          <TrafficLightBadge value={Number(d.qualityIndexScore) || 0} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
