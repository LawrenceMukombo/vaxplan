import { useState, useMemo } from "react";
import * as XLSX from "@e965/xlsx";
import {
  createRolloutPreset,
  computeRolloutBudget,
  CATEGORY_LABELS,
  type RolloutTier,
  type RolloutParameters,
  type RolloutLineItem,
  type RolloutMilestone,
  type BudgetCategory,
} from "@shared/rolloutCalculator";
import { TrafficLightBadge } from "@/components/TrafficLightBadge";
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
  Calculator,
  Download,
  FileSpreadsheet,
  Printer,
  Plus,
  Trash2,
  RefreshCw,
  Building2,
  Globe2,
  MapPin,
  CalendarClock,
  CheckCircle2,
  Unlock,
} from "lucide-react";

const fmtMoney = (val: number, currency = "USD") => {
  const num = Number.isFinite(val) ? val : 0;
  if (currency === "USD") {
    return `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${currency} ${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function RolloutCalculator() {
  const initial = useMemo(() => createRolloutPreset("district"), []);
  const [params, setParams] = useState<RolloutParameters>(initial.params);
  const [items, setItems] = useState<RolloutLineItem[]>(initial.items);
  const [milestones, setMilestones] = useState<RolloutMilestone[]>(initial.milestones);

  const summary = useMemo(() => computeRolloutBudget(params, items), [params, items]);

  const applyTierPreset = (tier: RolloutTier) => {
    const preset = createRolloutPreset(tier);
    setParams(preset.params);
    setItems(preset.items);
    setMilestones(preset.milestones);
  };

  const syncQuantitiesFromParams = () => {
    const totalChws = Math.round(params.facilitiesCount * params.chwsPerFacility);
    setItems((prev) =>
      prev.map((item) => {
        if (item.formulaLink === "chws") return { ...item, quantity: totalChws };
        if (item.formulaLink === "facilities") return { ...item, quantity: params.facilitiesCount };
        if (item.formulaLink === "districts") return { ...item, quantity: params.districtsCount };
        if (item.formulaLink === "provinces") return { ...item, quantity: params.provincesCount };
        return item;
      }),
    );
  };

  const updateItem = (id: string, patch: Partial<RolloutLineItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const addLineItem = (category: BudgetCategory) => {
    setItems((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        category,
        name: "Custom Rollout Line Item",
        unitLabel: "Units",
        quantity: 1,
        unitCostUsd: 100,
        monthsMultiplier: category === "connectivity_opex",
        notes: "Editable line item",
        formulaLink: "fixed",
      },
    ]);
  };

  const removeLineItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const updateMilestone = (id: string, patch: Partial<RolloutMilestone>) => {
    setMilestones((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const addMilestone = () => {
    setMilestones((prev) => [
      ...prev,
      {
        id: `ms-${Date.now()}`,
        phase: "go_live",
        timelineWindow: "Custom Window",
        activity: "New Rollout Milestone Activity",
        responsibleLead: "EPI Program Lead",
        deliverable: "Verified sign-off artifact",
        readinessPct: 50,
      },
    ]);
  };

  const removeMilestone = (id: string) => {
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  };

  const handleDownloadExcel = () => {
    const wb = XLSX.utils.book_new();
    const fx = params.exchangeRateToUsd > 0 ? params.exchangeRateToUsd : 1;

    // Sheet 1: Parameters & Executive Summary (with live Excel formulas)
    const summaryRows: any[][] = [
      [`VaxPlan ${params.tier.toUpperCase()} Rollout Plan & Budget Calculator`],
      ["Jurisdiction / Country", params.jurisdictionName],
      ["Rollout Tier", params.tier.toUpperCase()],
      ["Local Currency Code", params.currencyCode],
      ["Exchange Rate (Local per 1 USD)", fx],
      ["Provinces / Regions", params.provincesCount],
      ["Districts", params.districtsCount],
      ["Target Health Facilities", params.facilitiesCount],
      ["CHWs per Facility", params.chwsPerFacility],
      ["Total CHWs (Formula)", { f: "ROUND(B8*B9,0)" }],
      ["Rollout Duration (Months)", params.rolloutMonths],
      ["Hosting Model", params.hostingModel],
      ["Contingency (%)", params.contingencyPct],
      [],
      ["EXECUTIVE SUMMARY", "USD", params.currencyCode],
      ["Total Server & Hosting CAPEX", summary.categoryTotalsUsd.server_hosting_capex, { f: "B16*$B$5" }],
      ["Total Hardware & Field Gear CAPEX", summary.categoryTotalsUsd.hardware_field_capex, { f: "B17*$B$5" }],
      ["Total Recurring Connectivity OPEX", summary.categoryTotalsUsd.connectivity_opex, { f: "B18*$B$5" }],
      ["Total Training, Supervision & M&E", summary.categoryTotalsUsd.training_supervision_me, { f: "B19*$B$5" }],
      ["Subtotal Before Contingency", { f: "SUM(B16:B19)" }, { f: "B20*$B$5" }],
      ["Contingency Reserve", { f: "B20*(B13/100)" }, { f: "B21*$B$5" }],
      ["GRAND TOTAL ROLLOUT BUDGET", { f: "B20+B21" }, { f: "B22*$B$5" }],
      ["Average Cost per Health Facility", { f: "IF(B8>0,B22/B8,0)" }, { f: "IF(B8>0,C22/B8,0)" }],
      ["Average Cost per CHW", { f: "IF(B10>0,B22/B10,0)" }, { f: "IF(B10>0,C22/B10,0)" }],
      ["Average Cost per District", { f: "IF(B7>0,B22/B7,0)" }, { f: "IF(B7>0,C22/B7,0)" }],
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    wsSummary["!cols"] = [{ wch: 38 }, { wch: 20 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, "Summary & Parameters");

    // Sheet 2: Detailed CAPEX & OPEX Budget with live row formulas
    const budgetHeader = [
      "Category",
      "Line Item",
      "Unit",
      "Quantity",
      "Unit Cost (USD)",
      "Months",
      "Total (USD)",
      `Total (${params.currencyCode})`,
      "Notes",
    ];
    const budgetRows: any[][] = [budgetHeader];
    summary.computedItems.forEach((item, idx) => {
      const r = idx + 2;
      budgetRows.push([
        CATEGORY_LABELS[item.category],
        item.name,
        item.unitLabel,
        item.quantity,
        item.unitCostUsd,
        item.monthsMultiplier ? params.rolloutMonths : 1,
        { f: `D${r}*E${r}*F${r}` },
        { f: `G${r}*'Summary & Parameters'!$B$5` },
        item.notes,
      ]);
    });
    const lastRow = budgetRows.length;
    budgetRows.push([
      "TOTAL",
      "Subtotal (All Categories)",
      "",
      "",
      "",
      "",
      { f: `SUM(G2:G${lastRow})` },
      { f: `SUM(H2:H${lastRow})` },
      "",
    ]);
    const wsBudget = XLSX.utils.aoa_to_sheet(budgetRows);
    wsBudget["!cols"] = [
      { wch: 30 },
      { wch: 38 },
      { wch: 14 },
      { wch: 10 },
      { wch: 15 },
      { wch: 10 },
      { wch: 16 },
      { wch: 18 },
      { wch: 42 },
    ];
    XLSX.utils.book_append_sheet(wb, wsBudget, "CAPEX & OPEX Budget");

    // Sheet 3: Phased Rollout Action Plan (WHO MLM Module 13)
    const planRows: any[][] = [
      ["Phase", "Timeline Window", "Rollout Activity", "Responsible Lead", "Key Deliverable", "Readiness (%)"],
      ...milestones.map((m) => [
        m.phase.replace(/_/g, " ").toUpperCase(),
        m.timelineWindow,
        m.activity,
        m.responsibleLead,
        m.deliverable,
        m.readinessPct,
      ]),
    ];
    const wsPlan = XLSX.utils.aoa_to_sheet(planRows);
    wsPlan["!cols"] = [{ wch: 16 }, { wch: 18 }, { wch: 48 }, { wch: 28 }, { wch: 42 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsPlan, "Rollout Action Plan");

    // Sheet 4: Sign-Off
    const signOffRows = [
      ["VaxPlan Rollout Plan — Governance & Budget Sign-Off"],
      ["Jurisdiction", params.jurisdictionName],
      ["Rollout Tier", params.tier.toUpperCase()],
      ["Generated Date", new Date().toISOString().slice(0, 10)],
      [],
      ["Role", "Name", "Signature", "Date"],
      ["EPI Program Manager / Focal Point", "", "", ""],
      ["Director of Public Health / DHO", "", "", ""],
      ["Finance & Procurement Lead", "", "", ""],
      ["HMIS / Digital Health Lead", "", "", ""],
    ];
    const wsSign = XLSX.utils.aoa_to_sheet(signOffRows);
    wsSign["!cols"] = [{ wch: 34 }, { wch: 26 }, { wch: 24 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsSign, "Executive Sign-Off");

    const safeName = params.jurisdictionName.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
    XLSX.writeFile(wb, `VaxPlan_${params.tier}_Rollout_Plan_${safeName || "Template"}.xlsx`);
  };

  const handleDownloadCsv = () => {
    const header = ["Category", "Line Item", "Unit", "Quantity", "Unit Cost (USD)", "Months", "Total (USD)", `Total (${params.currencyCode})`, "Notes"];
    const rows = summary.computedItems.map((it) => [
      CATEGORY_LABELS[it.category],
      it.name,
      it.unitLabel,
      it.quantity,
      it.unitCostUsd,
      it.monthsMultiplier ? params.rolloutMonths : 1,
      it.totalUsd,
      it.totalLocal,
      it.notes,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `VaxPlan_${params.tier}_Rollout_Budget.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const avgReadiness = useMemo(() => {
    if (!milestones.length) return 0;
    return Number((milestones.reduce((s, m) => s + m.readinessPct, 0) / milestones.length).toFixed(1));
  }, [milestones]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
              <Calculator className="h-7 w-7 text-primary" />
              National, Provincial &amp; District Rollout Plan &amp; Calculator
            </h1>
            <Badge className="bg-emerald-600 text-white gap-1">
              <Unlock className="h-3 w-3" />
              Public Access · No Login Required
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground max-w-3xl">
            Configure hardware CAPEX, recurring connectivity OPEX, cascade training, and WHO MLM Module 13 rollout milestones for any District, Province, or Country — then download an editable formula-driven Excel workbook (.xlsx), CSV, or PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button onClick={handleDownloadExcel} className="gap-2">
            <FileSpreadsheet className="h-4 w-4" />
            Download Excel (.xlsx)
          </Button>
          <Button variant="outline" onClick={handleDownloadCsv} className="gap-2">
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="outline" onClick={() => window.print()} className="gap-2">
            <Printer className="h-4 w-4" />
            Print / PDF
          </Button>
        </div>
      </div>

      {/* Tier Preset Selector */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print:hidden">
        {(
          [
            {
              tier: "district" as RolloutTier,
              title: "District Rollout Template",
              desc: "22 health facilities · 60 CHWs · 6-month pilot baseline ($30,550 USD)",
              icon: MapPin,
            },
            {
              tier: "provincial" as RolloutTier,
              title: "Provincial Rollout Template",
              desc: "10 districts · 180 facilities · 495 CHWs · 9-month regional scale-up",
              icon: Building2,
            },
            {
              tier: "national" as RolloutTier,
              title: "National Rollout Template",
              desc: "10 provinces · 116 districts · 1,800 facilities · 12-month MoH deployment",
              icon: Globe2,
            },
          ] as const
        ).map(({ tier, title, desc, icon: Icon }) => {
          const active = params.tier === tier;
          return (
            <button
              key={tier}
              type="button"
              onClick={() => applyTierPreset(tier)}
              className={`text-left rounded-xl border p-4 transition-all ${
                active
                  ? "border-primary bg-primary/5 ring-2 ring-primary/20 shadow-sm"
                  : "border-border bg-card hover:border-primary/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <Icon className={`h-5 w-5 ${active ? "text-primary" : "text-muted-foreground"}`} />
                  {title}
                </div>
                {active && <Badge variant="default">Active</Badge>}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">{desc}</p>
            </button>
          );
        })}
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader className="pb-1">
            <CardDescription className="text-xs font-medium uppercase">Grand Total (USD)</CardDescription>
            <CardTitle className="text-2xl font-bold text-primary">
              {fmtMoney(summary.grandTotalUsd, "USD")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {fmtMoney(summary.grandTotalLocal, params.currencyCode)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs font-medium uppercase">Avg Cost / Facility</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {fmtMoney(summary.costPerFacilityUsd, "USD")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {fmtMoney(summary.costPerFacilityLocal, params.currencyCode)} ({params.facilitiesCount} HFs)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs font-medium uppercase">Total CAPEX</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {fmtMoney(summary.capexTotalUsd, "USD")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Hardware &amp; Hosting ({summary.grandTotalUsd > 0 ? Math.round((summary.capexTotalUsd / summary.grandTotalUsd) * 100) : 0}%)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs font-medium uppercase">Connectivity OPEX</CardDescription>
            <CardTitle className="text-2xl font-bold">
              {fmtMoney(summary.opexTotalUsd, "USD")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Over {params.rolloutMonths} months · {summary.totalChws} CHWs
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="text-xs font-medium uppercase">Plan Readiness</CardDescription>
            <CardTitle className="text-xl font-bold flex items-center gap-2">
              <TrafficLightBadge value={avgReadiness} />
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {milestones.length} WHO rollout milestones
          </CardContent>
        </Card>
      </div>

      {/* Main Workspace Tabs */}
      <Tabs defaultValue="budget" className="space-y-4">
        <TabsList>
          <TabsTrigger value="budget" className="gap-1.5">
            <Calculator className="h-4 w-4" />
            1. Parameters &amp; Budget Calculator
          </TabsTrigger>
          <TabsTrigger value="timeline" className="gap-1.5">
            <CalendarClock className="h-4 w-4" />
            2. Phased Rollout Plan &amp; Milestones
          </TabsTrigger>
        </TabsList>

        <TabsContent value="budget" className="space-y-6">
          {/* Global Parameters Card */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-lg">1. Global Rollout Parameters</CardTitle>
                <CardDescription>
                  Adjust jurisdiction scale, exchange rate, and rollout duration. Click "Sync Quantities" to auto-update CHW, facility, and district line items.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={syncQuantitiesFromParams} className="gap-1.5 print:hidden">
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Quantities
              </Button>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Country / Province / District Name</Label>
                <Input
                  value={params.jurisdictionName}
                  onChange={(e) => setParams({ ...params, jurisdictionName: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Local Currency Code</Label>
                <Input
                  value={params.currencyCode}
                  onChange={(e) => setParams({ ...params, currencyCode: e.target.value.toUpperCase().slice(0, 6) })}
                  placeholder="ZMW, USD, KES..."
                />
              </div>
              <div className="space-y-1.5">
                <Label>FX Rate ({params.currencyCode} per 1 USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={params.exchangeRateToUsd}
                  onChange={(e) => setParams({ ...params, exchangeRateToUsd: Number(e.target.value) || 1 })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Provinces / Regions</Label>
                <Input
                  type="number"
                  min={1}
                  value={params.provincesCount}
                  onChange={(e) => setParams({ ...params, provincesCount: Math.max(1, Number(e.target.value) || 1) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Districts</Label>
                <Input
                  type="number"
                  min={1}
                  value={params.districtsCount}
                  onChange={(e) => setParams({ ...params, districtsCount: Math.max(1, Number(e.target.value) || 1) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Target Health Facilities</Label>
                <Input
                  type="number"
                  min={1}
                  value={params.facilitiesCount}
                  onChange={(e) => setParams({ ...params, facilitiesCount: Math.max(1, Number(e.target.value) || 1) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>CHWs per Facility (Total: {summary.totalChws})</Label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={params.chwsPerFacility}
                  onChange={(e) => setParams({ ...params, chwsPerFacility: Math.max(0, Number(e.target.value) || 0) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Rollout Duration (Months)</Label>
                <Input
                  type="number"
                  min={1}
                  value={params.rolloutMonths}
                  onChange={(e) => setParams({ ...params, rolloutMonths: Math.max(1, Number(e.target.value) || 1) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Contingency Reserve (%)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={30}
                  value={params.contingencyPct}
                  onChange={(e) => setParams({ ...params, contingencyPct: Math.max(0, Number(e.target.value) || 0) })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Hosting &amp; Infrastructure Model</Label>
                <Select
                  value={params.hostingModel}
                  onValueChange={(v) => setParams({ ...params, hostingModel: v as RolloutParameters["hostingModel"] })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="national_moh_shared">Existing National MoH Workspace (Zero Marginal Server Cost)</SelectItem>
                    <SelectItem value="dedicated_cloud">Dedicated Cloud Cluster (High Availability)</SelectItem>
                    <SelectItem value="hybrid_onprem">Hybrid MoH On-Premises + Regional Offline Nodes</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Line Items Grouped by Section */}
          {(Object.keys(CATEGORY_LABELS) as BudgetCategory[]).map((cat) => {
            const catItems = summary.computedItems.filter((i) => i.category === cat);
            return (
              <Card key={cat}>
                <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                  <div>
                    <CardTitle className="text-base">{CATEGORY_LABELS[cat]}</CardTitle>
                    <CardDescription className="text-xs">
                      Subtotal: {fmtMoney(summary.categoryTotalsUsd[cat], "USD")} ·{" "}
                      {fmtMoney(summary.categoryTotalsLocal[cat], params.currencyCode)}
                    </CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => addLineItem(cat)} className="gap-1 print:hidden">
                    <Plus className="h-3.5 w-3.5" />
                    Add Line Item
                  </Button>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                        <th className="py-2 pr-3">Item Description</th>
                        <th className="py-2 px-2 w-24">Qty</th>
                        <th className="py-2 px-2 w-28">Unit Cost ($)</th>
                        <th className="py-2 px-2 w-20 text-center">Months</th>
                        <th className="py-2 px-2 text-right w-32">Total (USD)</th>
                        <th className="py-2 px-2 text-right w-36">Total ({params.currencyCode})</th>
                        <th className="py-2 pl-2 w-10 print:hidden" />
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {catItems.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-4 text-center text-xs text-muted-foreground">
                            No items in this section yet. Click "Add Line Item" to include costs.
                          </td>
                        </tr>
                      ) : (
                        catItems.map((item) => (
                          <tr key={item.id} className="hover:bg-muted/30">
                            <td className="py-2 pr-3">
                              <Input
                                value={item.name}
                                onChange={(e) => updateItem(item.id, { name: e.target.value })}
                                className="h-8 text-sm font-medium"
                              />
                              <Input
                                value={item.notes}
                                onChange={(e) => updateItem(item.id, { notes: e.target.value })}
                                className="h-7 mt-1 text-xs text-muted-foreground border-dashed"
                                placeholder="Assumption / note"
                              />
                            </td>
                            <td className="py-2 px-2 align-top">
                              <Input
                                type="number"
                                min={0}
                                value={item.quantity}
                                onChange={(e) => updateItem(item.id, { quantity: Number(e.target.value) || 0 })}
                                className="h-8 text-right"
                              />
                            </td>
                            <td className="py-2 px-2 align-top">
                              <Input
                                type="number"
                                step="0.01"
                                min={0}
                                value={item.unitCostUsd}
                                onChange={(e) => updateItem(item.id, { unitCostUsd: Number(e.target.value) || 0 })}
                                className="h-8 text-right"
                              />
                            </td>
                            <td className="py-2 px-2 align-top text-center">
                              <Badge variant={item.monthsMultiplier ? "secondary" : "outline"} className="text-xs">
                                {item.monthsMultiplier ? `${params.rolloutMonths}m` : "1×"}
                              </Badge>
                            </td>
                            <td className="py-2 px-2 align-top text-right font-semibold">
                              {fmtMoney(item.totalUsd, "USD")}
                            </td>
                            <td className="py-2 px-2 align-top text-right text-muted-foreground">
                              {fmtMoney(item.totalLocal, params.currencyCode)}
                            </td>
                            <td className="py-2 pl-2 align-top print:hidden">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                onClick={() => removeLineItem(item.id)}
                                title="Remove line item"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            );
          })}
        </TabsContent>

        <TabsContent value="timeline" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">WHO MLM Module 13 Phased Rollout Plan</CardTitle>
                <CardDescription>
                  Customize activities, responsible owners, deliverables, and readiness scores. Included automatically in your Excel download.
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={addMilestone} className="gap-1.5 print:hidden">
                <Plus className="h-4 w-4" />
                Add Milestone
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {milestones.map((m) => (
                <div key={m.id} className="rounded-lg border p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-2 space-y-1">
                    <Label className="text-xs">Window</Label>
                    <Input
                      value={m.timelineWindow}
                      onChange={(e) => updateMilestone(m.id, { timelineWindow: e.target.value })}
                      className="h-8 text-xs font-semibold"
                    />
                  </div>
                  <div className="md:col-span-4 space-y-1">
                    <Label className="text-xs">Activity</Label>
                    <Input
                      value={m.activity}
                      onChange={(e) => updateMilestone(m.id, { activity: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <Label className="text-xs">Lead</Label>
                    <Input
                      value={m.responsibleLead}
                      onChange={(e) => updateMilestone(m.id, { responsibleLead: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <Label className="text-xs">Deliverable</Label>
                    <Input
                      value={m.deliverable}
                      onChange={(e) => updateMilestone(m.id, { deliverable: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="md:col-span-2 flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs">Readiness %</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={m.readinessPct}
                        onChange={(e) =>
                          updateMilestone(m.id, {
                            readinessPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <TrafficLightBadge value={m.readinessPct} />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive print:hidden"
                      onClick={() => removeMilestone(m.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  All edits are live and included in the multi-sheet Excel (.xlsx) workbook export.
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
