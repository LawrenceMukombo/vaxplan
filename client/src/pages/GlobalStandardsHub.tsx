import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { GeoCascadeFilter } from "@/components/GeoCascadeFilter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ShieldAlert,
  Thermometer,
  ClipboardCheck,
  Download,
  AlertTriangle,
  CheckCircle2,
  Plus,
} from "lucide-react";

interface GlobalStandardsHubProps {
  defaultTab?: "aefi" | "cold-chain" | "dqa";
}

export default function GlobalStandardsHub({ defaultTab = "aefi" }: GlobalStandardsHubProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"aefi" | "cold-chain" | "dqa">(defaultTab);
  const [geoProvinceId, setGeoProvinceId] = useState<number | null>(null);
  const [geoDistrictId, setGeoDistrictId] = useState<number | null>(null);
  const [geoFacilityId, setGeoFacilityId] = useState<number | null>(null);

  // Shared reference lookups
  const { data: facilities = [] } = useQuery<any[]>({ queryKey: ["/api/facilities"] });
  const { data: equipment = [] } = useQuery<any[]>({ queryKey: ["/api/cold-chain"] });
  const { data: scheduleAntigens = [] } = useQuery<any[]>({ queryKey: ["/api/immunization-schedule"] });

  const suspectVaccineOptions = useMemo(() => {
    const defaults = [
      "BCG",
      "OPV (bOPV / nOPV2)",
      "IPV",
      "Penta (DTP-HepB-Hib)",
      "PCV (Pneumococcal)",
      "Rotavirus",
      "MR (Measles-Rubella)",
      "Measles (MCV)",
      "Yellow Fever",
      "HPV",
      "Td (Tetanus-Diphtheria)",
      "Malaria (RTS,S / R21)",
      "MenA (Meningococcal A)",
      "Typhoid (TCV)",
      "Cholera (OCV)",
      "Hepatitis B (Birth Dose)",
      "COVID-19",
      "Other",
    ];
    const fromSchedule = Array.isArray(scheduleAntigens)
      ? scheduleAntigens
          .map((item: any) => String(item?.vaccineName || item?.antigen || item?.name || "").trim())
          .filter(Boolean)
      : [];
    return Array.from(new Set([...fromSchedule, ...defaults]));
  }, [scheduleAntigens]);

  const { data: districts = [] } = useQuery<any[]>({ queryKey: ["/api/districts"] });
  const districtProvinceMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of districts) m.set(Number(d.id), Number(d.provinceId));
    return m;
  }, [districts]);

  const scopedFacilities = useMemo(() => {
    if (geoFacilityId) return facilities.filter((f) => Number(f.id) === geoFacilityId);
    if (geoDistrictId) return facilities.filter((f) => Number(f.districtId) === geoDistrictId);
    if (geoProvinceId) {
      return facilities.filter((f) => {
        const provId = f.provinceId ?? districtProvinceMap.get(Number(f.districtId));
        return Number(provId) === geoProvinceId;
      });
    }
    return facilities;
  }, [facilities, districtProvinceMap, geoProvinceId, geoDistrictId, geoFacilityId]);

  // Phase 3 live queries
  const { data: aefiList = [], isLoading: aefiLoading } = useQuery<any[]>({ queryKey: ["/api/aefi"] });
  const { data: tempLogs = [], isLoading: tempLoading } = useQuery<any[]>({
    queryKey: ["/api/cold-chain/temperature-logs"],
  });
  const { data: dqaList = [], isLoading: dqaLoading } = useQuery<any[]>({ queryKey: ["/api/dqa"] });

  const facilityMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const f of facilities) m.set(Number(f.id), f.name);
    return m;
  }, [facilities]);

  // ─── AEFI Form State ───────────────────────────────────────────────────────
  const [aefiFacilityId, setAefiFacilityId] = useState("");
  const [aefiVaccine, setAefiVaccine] = useState("Penta (DTP-HepB-Hib)");
  const [aefiBatch, setAefiBatch] = useState("");
  const [aefiOnset, setAefiOnset] = useState(() => new Date().toISOString().slice(0, 10));
  const [aefiSerious, setAefiSerious] = useState(false);
  const [aefiCode, setAefiCode] = useState("");
  const [aefiDesc, setAefiDesc] = useState("");
  const [aefiOutcome, setAefiOutcome] = useState("recovering");

  const createAefiMutation = useMutation({
    mutationFn: async () => {
      return (await apiRequest("POST", "/api/aefi", {
        facilityId: Number(aefiFacilityId),
        vaccineName: aefiVaccine.trim(),
        batchNumber: aefiBatch.trim() || null,
        onsetDate: aefiOnset,
        isSerious: aefiSerious,
        reactionCode: aefiCode.trim() || null,
        reactionDescription: aefiDesc.trim(),
        outcome: aefiOutcome,
      })) as any;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/aefi"] });
      setAefiDesc("");
      setAefiBatch("");
      setAefiCode("");
      setAefiSerious(false);
      toast({ title: "AEFI Report Recorded", description: "Saved to the WHO AEFI pharmacovigilance register." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to record AEFI", description: err.message, variant: "destructive" });
    },
  });

  const updateCausalityMutation = useMutation({
    mutationFn: async ({ id, causalityClassification }: { id: string; causalityClassification: string }) => {
      return (await apiRequest("PATCH", `/api/aefi/${id}/causality`, { causalityClassification })) as any;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/aefi"] });
      toast({ title: "Causality Updated", description: "National AEFI Committee classification saved." });
    },
    onError: (err: any) => {
      toast({ title: "Update Failed", description: err.message, variant: "destructive" });
    },
  });

  const handleExportVigiFlow = async (id: string) => {
    try {
      const data = await apiRequest("GET", `/api/aefi/${id}/vigiflow`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vigiflow-aefi-${id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast({ title: "Export Failed", description: err.message, variant: "destructive" });
    }
  };

  // ─── Cold Chain Temperature Form State ─────────────────────────────────────
  const [tempEquipId, setTempEquipId] = useState("");
  const [tempC, setTempC] = useState("4.5");
  const [tempSession, setTempSession] = useState("morning");
  const [tempSource, setTempSource] = useState("manual");
  const [tempAction, setTempAction] = useState("");

  const selectedEquip = useMemo(
    () => equipment.find((e) => String(e.id) === tempEquipId),
    [equipment, tempEquipId],
  );

  const createTempMutation = useMutation({
    mutationFn: async () => {
      const facId = selectedEquip?.facilityId ?? Number(facilities[0]?.id || 0);
      return (await apiRequest("POST", "/api/cold-chain/temperature-logs", {
        equipmentId: Number(tempEquipId),
        facilityId: Number(facId),
        temperatureC: Number(tempC),
        readingSession: tempSession,
        source: tempSource,
        correctiveAction: tempAction.trim() || null,
      })) as any;
    },
    onSuccess: (created: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/cold-chain/temperature-logs"] });
      setTempAction("");
      toast({
        title: created.isExcursion ? `WHO Cold-Chain Excursion (${created.excursionType})` : "Temperature Logged",
        description: created.isExcursion
          ? `Reading ${created.temperatureC}°C is outside WHO 2–8°C safe range.`
          : `Reading ${created.temperatureC}°C is within safe range (2–8°C).`,
        variant: created.isExcursion ? "destructive" : "default",
      });
    },
    onError: (err: any) => {
      toast({ title: "Failed to log temperature", description: err.message, variant: "destructive" });
    },
  });

  const excursionStats = useMemo(() => {
    const total = tempLogs.length;
    const heat = tempLogs.filter((l) => l.excursionType === "heat_alarm").length;
    const freeze = tempLogs.filter((l) => l.excursionType === "freeze_alarm").length;
    return { total, heat, freeze, safe: total - heat - freeze };
  }, [tempLogs]);

  // ─── WHO DQA Form State ────────────────────────────────────────────────────
  const [dqaFacilityId, setDqaFacilityId] = useState("");
  const [dqaPeriod, setDqaPeriod] = useState("2026-Q4");
  const [dqaAntigen, setDqaAntigen] = useState("Penta3");
  const [dqaRecounted, setDqaRecounted] = useState("100");
  const [dqaReported, setDqaReported] = useState("100");
  const [dqaDhis2, setDqaDhis2] = useState("");
  const [dqaFindings, setDqaFindings] = useState("");

  const previewVf = useMemo(() => {
    const rec = Number(dqaRecounted) || 0;
    const rep = Number(dqaReported) || 0;
    if (rep <= 0) return rec === 0 ? "1.0000" : "0.0000";
    return (rec / rep).toFixed(4);
  }, [dqaRecounted, dqaReported]);

  const createDqaMutation = useMutation({
    mutationFn: async () => {
      return (await apiRequest("POST", "/api/dqa", {
        facilityId: Number(dqaFacilityId),
        assessmentPeriod: dqaPeriod.trim(),
        antigen: dqaAntigen.trim(),
        recountedRegisterDoses: Number(dqaRecounted),
        facilityReportedDoses: Number(dqaReported),
        districtDhis2Doses: dqaDhis2 ? Number(dqaDhis2) : null,
        findings: dqaFindings.trim() || null,
      })) as any;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dqa"] });
      setDqaFindings("");
      toast({ title: "WHO DQA Assessment Saved", description: `Verification Factor ${previewVf} recorded.` });
    },
    onError: (err: any) => {
      toast({ title: "Failed to save DQA", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">WHO Global Standards Workspace</h1>
        <p className="text-sm text-muted-foreground">
          AEFI Pharmacovigilance (VigiFlow/FHIR), WHO EVM E2 Cold Chain Temperature &amp; Excursions, and WHO DQA Verification Factor.
        </p>
      </div>

      <Card>
        <CardContent className="p-4">
          <GeoCascadeFilter
            provinceId={geoProvinceId}
            districtId={geoDistrictId}
            facilityId={geoFacilityId}
            onProvinceChange={(id) => {
              setGeoProvinceId(id);
              setGeoDistrictId(null);
              setGeoFacilityId(null);
            }}
            onDistrictChange={(id) => {
              setGeoDistrictId(id);
              setGeoFacilityId(null);
            }}
            onFacilityChange={(id) => {
              setGeoFacilityId(id);
              if (id) {
                setAefiFacilityId(String(id));
                setDqaFacilityId(String(id));
              }
            }}
            showFacility
            strictCascade
            testIdPrefix="global-std-geo"
          />
        </CardContent>
      </Card>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)}>
        <TabsList className="grid w-full grid-cols-3 max-w-2xl">
          <TabsTrigger value="aefi" className="gap-1.5">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            AEFI Safety ({aefiList.length})
          </TabsTrigger>
          <TabsTrigger value="cold-chain" className="gap-1.5">
            <Thermometer className="h-4 w-4" aria-hidden="true" />
            Cold Chain Temp ({tempLogs.length})
          </TabsTrigger>
          <TabsTrigger value="dqa" className="gap-1.5">
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            WHO DQA ({dqaList.length})
          </TabsTrigger>
        </TabsList>

        {/* ─── TAB 1: AEFI ─────────────────────────────────────────────────── */}
        <TabsContent value="aefi" className="space-y-6 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Plus className="h-4 w-4" /> Report Adverse Event Following Immunization (AEFI)
              </CardTitle>
              <CardDescription>
                WHO core AEFI notification with seriousness criteria and National Committee causality tracking.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="aefi-facility">Health Facility</Label>
                <Select value={aefiFacilityId} onValueChange={setAefiFacilityId}>
                  <SelectTrigger id="aefi-facility"><SelectValue placeholder="Select facility" /></SelectTrigger>
                  <SelectContent searchPlaceholder="Search health facility...">
                    {scopedFacilities.slice(0, 500).map((f) => (
                      <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aefi-vaccine">Suspect Vaccine</Label>
                <Select value={aefiVaccine} onValueChange={setAefiVaccine}>
                  <SelectTrigger id="aefi-vaccine"><SelectValue placeholder="Select suspect vaccine" /></SelectTrigger>
                  <SelectContent searchPlaceholder="Search vaccine...">
                    {suspectVaccineOptions.map((v) => (
                      <SelectItem key={v} value={v}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aefi-batch">Batch / Lot Number</Label>
                <Input id="aefi-batch" value={aefiBatch} onChange={(e) => setAefiBatch(e.target.value)} placeholder="e.g. LOT-2026A" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aefi-onset">Onset Date</Label>
                <Input id="aefi-onset" type="date" value={aefiOnset} onChange={(e) => setAefiOnset(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aefi-code">ICD-11 / MedDRA Code (Optional)</Label>
                <Input id="aefi-code" value={aefiCode} onChange={(e) => setAefiCode(e.target.value)} placeholder="e.g. NE80.3" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="aefi-outcome">Outcome</Label>
                <Select value={aefiOutcome} onValueChange={setAefiOutcome}>
                  <SelectTrigger id="aefi-outcome"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="recovered">Recovered</SelectItem>
                    <SelectItem value="recovering">Recovering</SelectItem>
                    <SelectItem value="not_recovered">Not Recovered</SelectItem>
                    <SelectItem value="sequelae">Recovered with Sequelae</SelectItem>
                    <SelectItem value="fatal">Fatal</SelectItem>
                    <SelectItem value="unknown">Unknown</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
                <Label htmlFor="aefi-desc">Clinical Reaction Description</Label>
                <Textarea id="aefi-desc" rows={2} value={aefiDesc} onChange={(e) => setAefiDesc(e.target.value)} placeholder="Describe symptoms, timing, and clinical management..." />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-4">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <Checkbox checked={aefiSerious} onCheckedChange={(v) => setAefiSerious(Boolean(v))} />
                  Serious AEFI (requires 24-hour national escalation &amp; investigation)
                </label>
                <Button
                  disabled={!aefiFacilityId || !aefiVaccine.trim() || aefiDesc.trim().length < 3 || createAefiMutation.isPending}
                  onClick={() => createAefiMutation.mutate()}
                >
                  Submit AEFI Report
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">AEFI Register</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {aefiLoading ? (
                <p className="text-sm text-muted-foreground">Loading AEFI reports...</p>
              ) : aefiList.length === 0 ? (
                <p className="text-sm text-muted-foreground">No AEFI reports recorded yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Vaccine / Lot</th>
                      <th className="py-2 pr-3">Facility</th>
                      <th className="py-2 pr-3">Severity</th>
                      <th className="py-2 pr-3">Reaction</th>
                      <th className="py-2 pr-3">Causality</th>
                      <th className="py-2">VigiFlow</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aefiList.map((r) => (
                      <tr key={r.id} className="border-b last:border-none">
                        <td className="py-2.5 pr-3 font-medium">
                          {r.vaccineName}
                          {r.batchNumber && <div className="text-xs text-muted-foreground">Lot: {r.batchNumber}</div>}
                        </td>
                        <td className="py-2.5 pr-3">{facilityMap.get(Number(r.facilityId)) ?? `Facility #${r.facilityId}`}</td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={r.isSerious ? "destructive" : "secondary"}>
                            {r.isSerious ? "Serious" : "Non-serious"}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 max-w-xs truncate" title={r.reactionDescription}>{r.reactionDescription}</td>
                        <td className="py-2.5 pr-3">
                          <Select
                            value={r.causalityClassification || "pending"}
                            onValueChange={(val) => updateCausalityMutation.mutate({ id: r.id, causalityClassification: val })}
                          >
                            <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pending">Pending Review</SelectItem>
                              <SelectItem value="consistent_causal">Consistent Causal</SelectItem>
                              <SelectItem value="indeterminate">Indeterminate</SelectItem>
                              <SelectItem value="inconsistent_coincidental">Inconsistent / Coincidental</SelectItem>
                              <SelectItem value="unclassifiable">Unclassifiable</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="py-2.5">
                          <Button variant="outline" size="sm" onClick={() => handleExportVigiFlow(r.id)} className="gap-1">
                            <Download className="h-3.5 w-3.5" /> JSON
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── TAB 2: COLD CHAIN TEMPERATURE ───────────────────────────────── */}
        <TabsContent value="cold-chain" className="space-y-6 mt-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Total Readings</div><div className="text-2xl font-bold">{excursionStats.total}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">In Range (2–8°C)</div><div className="text-2xl font-bold text-emerald-600">{excursionStats.safe}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Heat Alarms (&gt;8°C)</div><div className="text-2xl font-bold text-destructive">{excursionStats.heat}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Freeze Alarms (&lt;2°C)</div><div className="text-2xl font-bold text-blue-600">{excursionStats.freeze}</div></CardContent></Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Record Cold Chain Temperature Reading (WHO EVM E2)</CardTitle>
              <CardDescription>Readings outside 2.0°C – 8.0°C are automatically flagged as heat or freeze excursions.</CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="temp-equip">Cold Chain Equipment</Label>
                <Select value={tempEquipId} onValueChange={setTempEquipId}>
                  <SelectTrigger id="temp-equip"><SelectValue placeholder="Select unit" /></SelectTrigger>
                  <SelectContent>
                    {equipment.map((eq) => (
                      <SelectItem key={eq.id} value={String(eq.id)}>
                        {eq.brand || eq.equipmentType} {eq.model || ""} (#{eq.id})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="temp-c">Temperature (°C)</Label>
                <Input id="temp-c" type="number" step="0.1" value={tempC} onChange={(e) => setTempC(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="temp-session">Reading Session</Label>
                <Select value={tempSession} onValueChange={setTempSession}>
                  <SelectTrigger id="temp-session"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="morning">Morning</SelectItem>
                    <SelectItem value="afternoon">Afternoon</SelectItem>
                    <SelectItem value="rtm_iot">RTM IoT Sensor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="temp-source">Source</Label>
                <Select value={tempSource} onValueChange={setTempSource}>
                  <SelectTrigger id="temp-source"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Manual Chart</SelectItem>
                    <SelectItem value="fridgetag">Fridge-tag</SelectItem>
                    <SelectItem value="nexleaf">Nexleaf ColdTrace</SelectItem>
                    <SelectItem value="berlinger">Berlinger</SelectItem>
                    <SelectItem value="parsyl">Parsyl</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
                <Label htmlFor="temp-action">Corrective Action (if excursion)</Label>
                <Input id="temp-action" value={tempAction} onChange={(e) => setTempAction(e.target.value)} placeholder="e.g. Transferred stock to backup SDD, notified district cold chain technician" />
              </div>
              <div className="flex items-end">
                <Button className="w-full" disabled={!tempEquipId || createTempMutation.isPending} onClick={() => createTempMutation.mutate()}>
                  Log Temperature
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Recent Temperature &amp; Excursion Logs</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {tempLoading ? (
                <p className="text-sm text-muted-foreground">Loading temperature logs...</p>
              ) : tempLogs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No temperature readings recorded yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Timestamp</th>
                      <th className="py-2 pr-3">Equipment / Facility</th>
                      <th className="py-2 pr-3">Temp (°C)</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tempLogs.slice(0, 50).map((l) => (
                      <tr key={l.id} className="border-b last:border-none">
                        <td className="py-2 pr-3 whitespace-nowrap">{new Date(l.recordedAt).toLocaleString()}</td>
                        <td className="py-2 pr-3">Unit #{l.equipmentId} · {facilityMap.get(Number(l.facilityId)) ?? `Facility #${l.facilityId}`}</td>
                        <td className="py-2 pr-3 font-mono font-semibold">{l.temperatureC}°C</td>
                        <td className="py-2 pr-3">
                          {l.isExcursion ? (
                            <Badge variant="destructive" className="gap-1">
                              <AlertTriangle className="h-3 w-3" /> {l.excursionType}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="gap-1 text-emerald-700 border-emerald-500/30">
                              <CheckCircle2 className="h-3 w-3" /> Safe
                            </Badge>
                          )}
                        </td>
                        <td className="py-2 capitalize">{l.source} ({l.readingSession})</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ─── TAB 3: WHO DQA ──────────────────────────────────────────────── */}
        <TabsContent value="dqa" className="space-y-6 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">WHO Data Quality Assessment (Verification Factor)</CardTitle>
              <CardDescription>
                Compare primary facility register recounts against reported monthly totals (VF = Recounted / Reported; ideal range 0.95–1.05).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="dqa-facility">Health Facility</Label>
                <Select value={dqaFacilityId} onValueChange={setDqaFacilityId}>
                  <SelectTrigger id="dqa-facility"><SelectValue placeholder="Select facility" /></SelectTrigger>
                  <SelectContent>
                    {facilities.slice(0, 200).map((f) => (
                      <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dqa-period">Assessment Period</Label>
                <Input id="dqa-period" value={dqaPeriod} onChange={(e) => setDqaPeriod(e.target.value)} placeholder="2026-Q4" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dqa-antigen">Tracer Antigen</Label>
                <Input id="dqa-antigen" value={dqaAntigen} onChange={(e) => setDqaAntigen(e.target.value)} placeholder="Penta3 / MCV1" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dqa-recounted">Recounted Register Doses</Label>
                <Input id="dqa-recounted" type="number" min="0" value={dqaRecounted} onChange={(e) => setDqaRecounted(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dqa-reported">Facility Reported Doses</Label>
                <Input id="dqa-reported" type="number" min="0" value={dqaReported} onChange={(e) => setDqaReported(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dqa-dhis2">District / DHIS2 Total (Optional)</Label>
                <Input id="dqa-dhis2" type="number" min="0" value={dqaDhis2} onChange={(e) => setDqaDhis2(e.target.value)} />
              </div>
              <div className="sm:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="dqa-findings">Audit Findings &amp; Corrective Actions</Label>
                <Input id="dqa-findings" value={dqaFindings} onChange={(e) => setDqaFindings(e.target.value)} placeholder="Summarize tally sheet discrepancies or denominator checks..." />
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="text-xs">
                  <div className="text-muted-foreground">Live VF Preview</div>
                  <div className="text-lg font-mono font-bold">{previewVf}</div>
                </div>
                <Button disabled={!dqaFacilityId || createDqaMutation.isPending} onClick={() => createDqaMutation.mutate()}>
                  Save DQA
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">DQA Verification History</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {dqaLoading ? (
                <p className="text-sm text-muted-foreground">Loading DQA assessments...</p>
              ) : dqaList.length === 0 ? (
                <p className="text-sm text-muted-foreground">No DQA assessments recorded yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Period</th>
                      <th className="py-2 pr-3">Facility</th>
                      <th className="py-2 pr-3">Antigen</th>
                      <th className="py-2 pr-3">Recounted / Reported</th>
                      <th className="py-2 pr-3">Verification Factor</th>
                      <th className="py-2">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dqaList.map((d) => {
                      const acc = Number(d.accuracyRatioPercent);
                      const variant = acc >= 95 && acc <= 105 ? "outline" : acc >= 85 && acc <= 115 ? "secondary" : "destructive";
                      return (
                        <tr key={d.id} className="border-b last:border-none">
                          <td className="py-2 pr-3 font-medium">{d.assessmentPeriod}</td>
                          <td className="py-2 pr-3">{facilityMap.get(Number(d.facilityId)) ?? `Facility #${d.facilityId}`}</td>
                          <td className="py-2 pr-3">{d.antigen}</td>
                          <td className="py-2 pr-3 font-mono">{d.recountedRegisterDoses} / {d.facilityReportedDoses}</td>
                          <td className="py-2 pr-3 font-mono font-semibold">{d.verificationFactor}</td>
                          <td className="py-2"><Badge variant={variant}>{d.accuracyRatioPercent}%</Badge></td>
                        </tr>
                      );
                    })}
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
