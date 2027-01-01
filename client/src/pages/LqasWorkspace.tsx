import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "@e965/xlsx";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TrafficLightBadge } from "@/components/TrafficLightBadge";
import { GeoCascadeFilter } from "@/components/GeoCascadeFilter";
import {
  LQAS_DECISION_RULE_TABLE,
  LQAS_TARGET_COLUMNS,
  getLqasDecisionRule,
  evaluateMultiLotBatch,
  type LqasProtocol,
  type LqasLotInput,
} from "@shared/lqasEngine";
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
  Target,
  FileSpreadsheet,
  Download,
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Table2,
  Save,
  SlidersHorizontal,
} from "lucide-react";

const PROTOCOL_DEFAULTS: Record<LqasProtocol, { label: string; sampleSize: number; targetPct: number; desc: string }> = {
  who_sia_60: {
    label: "WHO SIA 60-Child (6×10 Clusters)",
    sampleSize: 60,
    targetPct: 90,
    desc: "≤3 unvaccinated = Pass (≥90%), 4–8 = Intermediate (80–89%), ≥9 = Fail (<80% Mop-Up).",
  },
  classic_lqas: {
    label: "Classic LQAS (SOP 2022 · n = 12–30)",
    sampleSize: 19,
    targetPct: 80,
    desc: "Exact FANTA/Valadez decision-rule table (default n=19, Alpha & Beta error ≤10%).",
  },
  who_rcm_20: {
    label: "WHO MLM Intra-Campaign RCM (20 HH)",
    sampleSize: 20,
    targetPct: 90,
    desc: "Rapid Convenience Monitoring: >2 unvaccinated children in 20 households triggers immediate mop-up.",
  },
  custom: {
    label: "Custom Configurable LQAS Protocol",
    sampleSize: 30,
    targetPct: 85,
    desc: "Define custom sample size n, coverage benchmark, and decision rule d.",
  },
};

export default function LqasWorkspace() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: districts = [] } = useQuery<any[]>({ queryKey: ["/api/districts"] });
  const { data: savedLqas = [] } = useQuery<any[]>({ queryKey: ["/api/sia/lqas"] });

  const [geoProvinceId, setGeoProvinceId] = useState<number | null>(null);
  const [geoDistrictId, setGeoDistrictId] = useState<number | null>(null);
  const [geoFacilityId, setGeoFacilityId] = useState<number | null>(null);
  const [geoCommunityId, setGeoCommunityId] = useState<number | null>(null);
  const [geoVillageId, setGeoVillageId] = useState<number | null>(null);

  const [mode, setMode] = useState<"single" | "multi">("multi");
  const [protocol, setProtocol] = useState<LqasProtocol>("who_sia_60");
  const [defaultSampleSize, setDefaultSampleSize] = useState<number>(60);
  const [defaultTargetPct, setDefaultTargetPct] = useState<number>(90);
  const [campaignName, setCampaignName] = useState("2026 National Measles-Rubella SIA");
  const [antigen, setAntigen] = useState("MR");

  const [lots, setLots] = useState<LqasLotInput[]>([
    {
      lotId: "LOT-001",
      lotName: "Central District — Urban Zone",
      districtName: "Central",
      protocol: "who_sia_60",
      sampleSize: 60,
      sampledCount: 60,
      vaccinatedCount: 58,
      targetPct: 90,
      lotPopulation: 18500,
      antigen: "MR",
    },
    {
      lotId: "LOT-002",
      lotName: "Northern District — Riverine",
      districtName: "Northern",
      protocol: "who_sia_60",
      sampleSize: 60,
      sampledCount: 60,
      vaccinatedCount: 54,
      targetPct: 90,
      lotPopulation: 14200,
      antigen: "MR",
    },
    {
      lotId: "LOT-003",
      lotName: "Eastern Border Supervision Area",
      districtName: "Eastern",
      protocol: "who_sia_60",
      sampleSize: 60,
      sampledCount: 60,
      vaccinatedCount: 49,
      targetPct: 90,
      lotPopulation: 16800,
      antigen: "MR",
    },
  ]);

  const applyProtocolChange = (next: LqasProtocol) => {
    setProtocol(next);
    const meta = PROTOCOL_DEFAULTS[next];
    setDefaultSampleSize(meta.sampleSize);
    setDefaultTargetPct(meta.targetPct);
    setLots((prev) =>
      prev.map((l) => {
        const ratio = l.sampledCount > 0 ? l.vaccinatedCount / l.sampledCount : 0.9;
        const nextSampled = meta.sampleSize;
        const nextVax = Math.min(nextSampled, Math.round(nextSampled * ratio));
        return {
          ...l,
          protocol: next,
          sampleSize: meta.sampleSize,
          sampledCount: nextSampled,
          vaccinatedCount: nextVax,
          targetPct: meta.targetPct,
        };
      }),
    );
  };

  const activeLots = useMemo(() => (mode === "single" ? lots.slice(0, 1) : lots), [mode, lots]);
  const batchSummary = useMemo(() => evaluateMultiLotBatch(activeLots), [activeLots]);
  const liveRuleInfo = useMemo(
    () => getLqasDecisionRule(defaultSampleSize, defaultTargetPct),
    [defaultSampleSize, defaultTargetPct],
  );

  const updateLot = (idx: number, patch: Partial<LqasLotInput>) => {
    setLots((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const addLot = () => {
    const nextIdx = lots.length + 1;
    const dist = districts[nextIdx - 1];
    setLots((prev) => [
      ...prev,
      {
        lotId: `LOT-${String(nextIdx).padStart(3, "0")}`,
        lotName: dist?.name ? `${dist.name} Supervision Area` : `Supervision Area ${nextIdx}`,
        districtName: dist?.name || `District ${nextIdx}`,
        protocol,
        sampleSize: defaultSampleSize,
        sampledCount: defaultSampleSize,
        vaccinatedCount: Math.round(defaultSampleSize * 0.92),
        targetPct: defaultTargetPct,
        lotPopulation: 12000,
        antigen,
      },
    ]);
  };

  const removeLot = (idx: number) => {
    setLots((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const filteredSavedLqas = useMemo(() => {
    const distById = new Map<number, any>();
    for (const d of districts) distById.set(d.id, d);
    return (savedLqas || []).filter((row: any) => {
      if (geoDistrictId !== null && row.districtId !== geoDistrictId) return false;
      if (geoProvinceId !== null) {
        const d = row.districtId ? distById.get(row.districtId) : null;
        if (!d || d.provinceId !== geoProvinceId) return false;
      }
      return true;
    });
  }, [savedLqas, districts, geoProvinceId, geoDistrictId]);

  const saveLqasMutation = useMutation({
    mutationFn: async (lotIdx: number) => {
      const lot = activeLots[lotIdx];
      const ev = batchSummary.evaluations[lotIdx];
      const matchedDist = districts.find(
        (d: any) =>
          (geoDistrictId && d.id === geoDistrictId) ||
          (lot.districtName && d.name?.toLowerCase() === lot.districtName.toLowerCase()),
      );
      return await apiRequest("POST", "/api/sia/lqas", {
        districtId: geoDistrictId ?? matchedDist?.id ?? null,
        campaignName,
        lotName: lot.lotName,
        assessmentType: lot.protocol === "who_rcm_20" ? "rca" : "lqas",
        clustersSampled: lot.protocol === "who_sia_60" ? 6 : 1,
        childrenSampled: ev.sampledCount,
        childrenVaccinated: ev.vaccinatedCount,
        decisionThresholdMaxUnvaccinated: ev.maxUnvaccinatedAllowed,
        topMissedReasons: ev.qcFlags || [],
        supervisorNotes: `[${lot.protocol.toUpperCase()}] Antigen: ${lot.antigen || antigen} · Decision rule d=${ev.decisionRuleUsed}. ${ev.recommendedAction}`,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sia/lqas"] });
      toast({ title: "LQAS Lot Saved", description: "Lot evaluation persisted to VaxPlan database." });
    },
    onError: (err: any) => {
      toast({ title: "Could not save LQAS lot", description: err.message, variant: "destructive" });
    },
  });

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const summarySheet = XLSX.utils.aoa_to_sheet([
      ["VaxPlan LQAS & RCM Intelligence Report"],
      ["Campaign", campaignName],
      ["Protocol", PROTOCOL_DEFAULTS[protocol].label],
      ["Mode", mode.toUpperCase()],
      ["Total Lots", batchSummary.totalLots],
      ["Passed Lots", batchSummary.passedCount],
      ["Intermediate Lots", batchSummary.intermediateCount],
      ["Failed Lots (Mop-Up)", batchSummary.failedCount],
      ["Pass Rate (%)", batchSummary.passRatePct],
      ["Population-Weighted Coverage (%)", batchSummary.weightedCoveragePct],
      ["95% Confidence Interval (%)", `${batchSummary.ci95LowerPct}% - ${batchSummary.ci95UpperPct}%`],
      ["QC Flags Detected", batchSummary.qcIssueCount],
    ]);
    XLSX.utils.book_append_sheet(wb, summarySheet, "Executive Summary");

    const lotRows = [
      ["Lot ID", "Supervision Area", "District", "Protocol", "Sampled (n)", "Vaccinated", "Unvaccinated", "Coverage (%)", "Decision Rule (d)", "Status", "QC Flags", "Recommended Action"],
      ...batchSummary.evaluations.map((e) => [
        e.lotId,
        e.lotName,
        e.districtName || "",
        e.protocol,
        e.sampledCount,
        e.vaccinatedCount,
        e.unvaccinatedCount,
        e.pointCoveragePct,
        e.decisionRuleUsed,
        e.status.toUpperCase(),
        e.qcFlags.join("; "),
        e.recommendedAction,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lotRows), "Lot Evaluations");

    XLSX.writeFile(wb, `VaxPlan_LQAS_${protocol}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
              <Target className="h-7 w-7 text-primary" />
              WHO LQAS &amp; Intra-Campaign RCM Intelligence Suite
            </h1>
            <Badge variant="secondary">LQAS SOP 2022 + WHO SIA 60-Child + 20-HH RCM</Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Configurable Single-Lot and Multi-Lot Lot Quality Assurance Sampling with exact decision-rule lookup (n=12–30), population-weighted 95% CIs, automated QC checks, and prioritized mop-up queues.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-muted/40 p-1">
            <Button size="sm" variant={mode === "single" ? "default" : "ghost"} onClick={() => setMode("single")} className="h-8 text-xs">
              Single-Lot Mode
            </Button>
            <Button size="sm" variant={mode === "multi" ? "default" : "ghost"} onClick={() => setMode("multi")} className="h-8 text-xs">
              Multi-Lot / Multi-District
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
            testIdPrefix="lqas-geo"
          />
        </CardContent>
      </Card>

      {/* Protocol Configuration Bar */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">Sampling Protocol</Label>
            <Select value={protocol} onValueChange={(v) => applyProtocolChange(v as LqasProtocol)}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PROTOCOL_DEFAULTS) as LqasProtocol[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {PROTOCOL_DEFAULTS[key].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Sample Size (n)</Label>
            <Input
              type="number"
              min={10}
              max={200}
              value={defaultSampleSize}
              onChange={(e) => {
                const n = Math.max(10, Number(e.target.value) || 19);
                setDefaultSampleSize(n);
                setLots((prev) => prev.map((l) => ({ ...l, sampleSize: n })));
              }}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Target Coverage (%)</Label>
            <Input
              type="number"
              min={10}
              max={95}
              step={5}
              value={defaultTargetPct}
              onChange={(e) => {
                const t = Math.max(10, Math.min(95, Number(e.target.value) || 80));
                setDefaultTargetPct(t);
                setLots((prev) => prev.map((l) => ({ ...l, targetPct: t })));
              }}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Campaign / Antigen</Label>
            <Input value={antigen} onChange={(e) => setAntigen(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="sm:col-span-2 lg:col-span-5 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
            <span>{PROTOCOL_DEFAULTS[protocol].desc}</span>
            {protocol === "classic_lqas" && (
              <Badge variant={liveRuleInfo.alphaBetaRisk === "low_le_10" ? "secondary" : "destructive"} className="text-[11px]">
                Decision Rule d = {liveRuleInfo.decisionRule ?? "N/A"} · {liveRuleInfo.note}
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Weighted Coverage</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={batchSummary.weightedCoveragePct} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            95% CI: {batchSummary.ci95LowerPct}% – {batchSummary.ci95UpperPct}%
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Lot Pass Rate</CardDescription>
            <CardTitle className="text-2xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={batchSummary.passRatePct} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {batchSummary.passedCount} / {batchSummary.totalLots} lots passed
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Intermediate Lots</CardDescription>
            <CardTitle className="text-2xl font-bold text-amber-600">{batchSummary.intermediateCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Targeted cluster mop-up</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Failed (Immediate Mop-Up)</CardDescription>
            <CardTitle className="text-2xl font-bold text-red-600">{batchSummary.failedCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {batchSummary.totalUnvaccinated} unvaccinated children found
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs uppercase">Data Quality / QC Flags</CardDescription>
            <CardTitle className="text-2xl font-bold">{batchSummary.qcIssueCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {batchSummary.qcIssueCount === 0 ? "All lots passed QC checks" : "Review flagged lots below"}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="lots" className="space-y-4">
        <TabsList>
          <TabsTrigger value="lots" className="gap-1.5">
            <SlidersHorizontal className="h-4 w-4" />
            1. {mode === "multi" ? "Multi-Lot Evaluation Grid" : "Single-Lot Calculator"}
          </TabsTrigger>
          <TabsTrigger value="mopup" className="gap-1.5">
            <ShieldAlert className="h-4 w-4" />
            2. Mop-Up Priority Queue ({batchSummary.mopUpPriorityQueue.length})
          </TabsTrigger>
          <TabsTrigger value="table" className="gap-1.5">
            <Table2 className="h-4 w-4" />
            3. Official LQAS Decision-Rule Table (n=12–30)
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5">
            <CheckCircle2 className="h-4 w-4" />
            4. Saved LQAS History ({filteredSavedLqas.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="lots">
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">Supervision Area Lots &amp; Automated Classification</CardTitle>
                <CardDescription>Edit sampled and vaccinated counts to compute decision rules, traffic-light status, and QC checks live.</CardDescription>
              </div>
              {mode === "multi" && (
                <Button size="sm" variant="outline" onClick={addLot} className="gap-1">
                  <Plus className="h-4 w-4" />
                  Add Supervision Lot
                </Button>
              )}
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-2">Lot ID</th>
                    <th className="py-2 px-2">Supervision Area / District</th>
                    <th className="py-2 px-2 text-right">Target Pop</th>
                    <th className="py-2 px-2 text-right">Sampled (n)</th>
                    <th className="py-2 px-2 text-right">Vaccinated</th>
                    <th className="py-2 px-2 text-right">Unvax</th>
                    <th className="py-2 px-2 text-center">Coverage</th>
                    <th className="py-2 px-2 text-center">Decision</th>
                    <th className="py-2 pl-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {activeLots.map((lot, idx) => {
                    const ev = batchSummary.evaluations[idx];
                    return (
                      <tr key={`${lot.lotId}-${idx}`} className="hover:bg-muted/30">
                        <td className="py-2 pr-2">
                          <Input
                            value={lot.lotId}
                            onChange={(e) => updateLot(idx, { lotId: e.target.value })}
                            className="h-8 w-24 text-xs font-mono"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            value={lot.lotName}
                            onChange={(e) => updateLot(idx, { lotName: e.target.value })}
                            className="h-8 min-w-[180px] text-xs font-medium"
                          />
                          {ev.qcFlags.length > 0 && (
                            <p className="text-[10px] text-amber-600 mt-0.5 flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              {ev.qcFlags.join(" · ")}
                            </p>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            min={0}
                            value={lot.lotPopulation ?? 0}
                            onChange={(e) => updateLot(idx, { lotPopulation: Number(e.target.value) || 0 })}
                            className="h-8 w-24 text-right text-xs"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            min={0}
                            value={lot.sampledCount}
                            onChange={(e) => updateLot(idx, { sampledCount: Number(e.target.value) || 0 })}
                            className="h-8 w-16 text-right text-xs"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            type="number"
                            min={0}
                            value={lot.vaccinatedCount}
                            onChange={(e) => updateLot(idx, { vaccinatedCount: Number(e.target.value) || 0 })}
                            className="h-8 w-16 text-right text-xs"
                          />
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-semibold">{ev.unvaccinatedCount}</td>
                        <td className="py-2 px-2 text-center">
                          <TrafficLightBadge value={ev.pointCoveragePct} />
                        </td>
                        <td className="py-2 px-2 text-center">
                          <Badge
                            className={
                              ev.status === "pass"
                                ? "bg-emerald-600 text-white"
                                : ev.status === "intermediate"
                                  ? "bg-amber-500 text-white"
                                  : "bg-red-600 text-white"
                            }
                          >
                            {ev.status.toUpperCase()} (d={ev.decisionRuleUsed})
                          </Badge>
                        </td>
                        <td className="py-2 pl-2 text-right whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs mr-1"
                            onClick={() => saveLqasMutation.mutate(idx)}
                            disabled={saveLqasMutation.isPending}
                          >
                            <Save className="h-3.5 w-3.5" />
                          </Button>
                          {mode === "multi" && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => removeLot(idx)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {savedLqas.length > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {savedLqas.length} historical LQAS lot record(s) stored in PostgreSQL for this tenant.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mopup">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Prioritized Mop-Up Action Queue</CardTitle>
              <CardDescription>Lots failing or falling in the intermediate band, ranked by lowest coverage and highest unvaccinated count.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {batchSummary.mopUpPriorityQueue.length === 0 ? (
                <div className="py-8 text-center text-sm text-emerald-700 flex flex-col items-center gap-2">
                  <CheckCircle2 className="h-8 w-8" />
                  All evaluated lots passed! No immediate mop-up required.
                </div>
              ) : (
                batchSummary.mopUpPriorityQueue.map((lot, idx) => (
                  <div key={lot.lotId} className="rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant="destructive">Priority #{idx + 1}</Badge>
                        <span className="font-semibold text-sm">{lot.lotName}</span>
                        <TrafficLightBadge value={lot.pointCoveragePct} />
                      </div>
                      <p className="text-xs text-muted-foreground">{lot.recommendedAction}</p>
                    </div>
                    <div className="text-xs font-mono text-right">
                      <div>Unvaccinated: <strong>{lot.unvaccinatedCount} / {lot.sampledCount}</strong></div>
                      <div>Max Allowed: ≤{lot.maxUnvaccinatedAllowed}</div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="table">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Official LQAS Decision-Rule Table (n = 12 to 30 · LQAS SOP 2022)</CardTitle>
              <CardDescription>
                Minimum number of vaccinated/compliant individuals required to PASS at each target coverage (10%–95%). Highlighted row matches your active sample size (n={defaultSampleSize}).
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs border-collapse text-center">
                <thead>
                  <tr className="border-b bg-muted/40">
                    <th className="p-1.5 text-left font-bold">n</th>
                    {LQAS_TARGET_COLUMNS.map((t) => (
                      <th key={t} className={`p-1.5 ${t === defaultTargetPct ? "bg-primary/15 text-primary font-bold" : ""}`}>
                        {t}%
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {Object.entries(LQAS_DECISION_RULE_TABLE).map(([nStr, row]) => {
                    const nVal = Number(nStr);
                    const isActiveRow = nVal === defaultSampleSize;
                    return (
                      <tr key={nStr} className={isActiveRow ? "bg-primary/10 font-bold" : "hover:bg-muted/20"}>
                        <td className="p-1.5 text-left font-mono">{nVal}</td>
                        {LQAS_TARGET_COLUMNS.map((t) => {
                          const d = row[t];
                          return (
                            <td
                              key={t}
                              className={`p-1.5 font-mono ${isActiveRow && t === defaultTargetPct ? "bg-primary text-primary-foreground rounded" : ""}`}
                            >
                              {d === null ? "—" : d}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Saved LQAS &amp; RCM Evaluations</CardTitle>
              <CardDescription>
                Persisted campaign lot evaluations filtered by the active administrative hierarchy.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {filteredSavedLqas.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No saved LQAS evaluations match the selected geographic filter yet.
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left">
                      <th className="p-2 font-semibold">Campaign</th>
                      <th className="p-2 font-semibold">Lot / Supervision Area</th>
                      <th className="p-2 font-semibold">Type</th>
                      <th className="p-2 font-semibold text-right">Sampled</th>
                      <th className="p-2 font-semibold text-right">Vaccinated</th>
                      <th className="p-2 font-semibold text-right">Coverage</th>
                      <th className="p-2 font-semibold">Status</th>
                      <th className="p-2 font-semibold">Assessed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredSavedLqas.map((row: any) => (
                      <tr key={row.id} className="hover:bg-muted/20">
                        <td className="p-2 font-medium">{row.campaignName}</td>
                        <td className="p-2">{row.lotName}</td>
                        <td className="p-2 uppercase font-mono">{row.assessmentType || "lqas"}</td>
                        <td className="p-2 text-right font-mono">{row.childrenSampled}</td>
                        <td className="p-2 text-right font-mono">{row.childrenVaccinated}</td>
                        <td className="p-2 text-right">
                          <TrafficLightBadge value={Number(row.coveragePercent || 0)} />
                        </td>
                        <td className="p-2">
                          <Badge variant={row.mopUpRequired ? "destructive" : "secondary"}>
                            {String(row.passStatus || (row.mopUpRequired ? "fail" : "pass")).toUpperCase()}
                          </Badge>
                        </td>
                        <td className="p-2 text-muted-foreground">
                          {row.assessedAt ? new Date(row.assessedAt).toLocaleDateString() : "—"}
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
