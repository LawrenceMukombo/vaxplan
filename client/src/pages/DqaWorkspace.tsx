import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TrafficLightBadge } from "@/components/TrafficLightBadge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ClipboardCheck, Download, Plus, CheckCircle2, AlertTriangle } from "lucide-react";

export default function DqaWorkspace() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: facilities = [] } = useQuery<any[]>({ queryKey: ["/api/facilities"] });
  const { data: dqaList = [], isLoading } = useQuery<any[]>({ queryKey: ["/api/dqa"] });

  const facilityMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const f of facilities) m.set(Number(f.id), f.name);
    return m;
  }, [facilities]);

  // 3-Source Verification Form
  const [facilityId, setFacilityId] = useState("");
  const [assessmentPeriod, setAssessmentPeriod] = useState("2026-Q4");
  const [antigen, setAntigen] = useState("Penta3");
  const [recounted, setRecounted] = useState("100");
  const [reported, setReported] = useState("100");
  const [dhis2Doses, setDhis2Doses] = useState("100");

  // 5 WHO DQS System Quality Domains (0-100%)
  const [recordingScore, setRecordingScore] = useState("85");
  const [storageReportingScore, setStorageReportingScore] = useState("80");
  const [monitoringScore, setMonitoringScore] = useState("75");
  const [denominatorsScore, setDenominatorsScore] = useState("80");
  const [systemDesignScore, setSystemDesignScore] = useState("85");

  const [timeliness, setTimeliness] = useState("90");
  const [completeness, setCompleteness] = useState("95");
  const [findings, setFindings] = useState("");
  const [correctiveActions, setCorrectiveActions] = useState("");

  const liveMetrics = useMemo(() => {
    const rec = Number(recounted) || 0;
    const rep = Number(reported) || 0;
    const vf = rep > 0 ? rec / rep : rec === 0 ? 1 : 0;
    const acc = vf * 100;
    const qi =
      ((Number(recordingScore) || 0) +
        (Number(storageReportingScore) || 0) +
        (Number(monitoringScore) || 0) +
        (Number(denominatorsScore) || 0) +
        (Number(systemDesignScore) || 0)) /
      5;
    return {
      vf: Number(vf.toFixed(4)),
      acc: Number(acc.toFixed(1)),
      qi: Number(qi.toFixed(1)),
    };
  }, [recounted, reported, recordingScore, storageReportingScore, monitoringScore, denominatorsScore, systemDesignScore]);

  const summary = useMemo(() => {
    if (dqaList.length === 0) {
      return { count: 0, meanVf: 0, meanAcc: 0, meanQi: 0, meanTime: 0, meanComp: 0 };
    }
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    return {
      count: dqaList.length,
      meanVf: avg(dqaList.map((d) => Number(d.verificationFactor) || 0)),
      meanAcc: avg(dqaList.map((d) => Number(d.accuracyRatioPercent) || 0)),
      meanQi: avg(dqaList.filter((d) => d.qualityIndexScore != null).map((d) => Number(d.qualityIndexScore))),
      meanTime: avg(dqaList.filter((d) => d.timelinessPercent != null).map((d) => Number(d.timelinessPercent))),
      meanComp: avg(dqaList.filter((d) => d.completenessPercent != null).map((d) => Number(d.completenessPercent))),
    };
  }, [dqaList]);

  const createDqaMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/dqa", {
        facilityId: Number(facilityId),
        assessmentPeriod: assessmentPeriod.trim(),
        antigen: antigen.trim(),
        recountedRegisterDoses: Number(recounted) || 0,
        facilityReportedDoses: Number(reported) || 0,
        districtDhis2Doses: dhis2Doses ? Number(dhis2Doses) : null,
        qualityIndexScore: liveMetrics.qi,
        timelinessPercent: Number(timeliness) || 0,
        completenessPercent: Number(completeness) || 0,
        findings: findings.trim() || null,
        correctiveActions: correctiveActions.trim() || null,
      })) as any,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dqa"] });
      setFindings("");
      setCorrectiveActions("");
      toast({
        title: "WHO DQA Assessment Recorded",
        description: `Verification Factor ${liveMetrics.vf} (${liveMetrics.acc}%) & Quality Index ${liveMetrics.qi}% saved.`,
      });
    },
    onError: (err: any) => {
      toast({ title: "Failed to save DQA", description: err.message, variant: "destructive" });
    },
  });

  const handleExportCsv = () => {
    const header = [
      "Period",
      "Facility",
      "Antigen",
      "Recounted Register",
      "Facility Reported",
      "District DHIS2",
      "Verification Factor",
      "Accuracy %",
      "DQS Quality Index %",
      "Timeliness %",
      "Completeness %",
      "Findings",
    ];
    const rows = dqaList.map((d) => [
      d.assessmentPeriod,
      facilityMap.get(Number(d.facilityId)) ?? `Facility #${d.facilityId}`,
      d.antigen,
      d.recountedRegisterDoses,
      d.facilityReportedDoses,
      d.districtDhis2Doses ?? "",
      d.verificationFactor,
      d.accuracyRatioPercent,
      d.qualityIndexScore ?? "",
      d.timelinessPercent ?? "",
      d.completenessPercent ?? "",
      `"${String(d.findings || "").replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vaxplan-who-dqa-assessments.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-primary" aria-hidden="true" />
            WHO Data Quality Assessment (DQA / DQS)
          </h1>
          <p className="text-sm text-muted-foreground">
            3-source immunization dose recount (Primary Register vs. Monthly Report vs. DHIS2), WHO Verification Factor (VF), and 5-domain DQS Quality Index with traffic-light scoring.
          </p>
        </div>
        <Button variant="outline" onClick={handleExportCsv} disabled={dqaList.length === 0} className="gap-1.5 shrink-0">
          <Download className="h-4 w-4" /> Export DQA CSV
        </Button>
      </div>

      {/* Traffic-Light KPI Summary */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Audits Completed</div><div className="text-2xl font-bold mt-1">{summary.count}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Mean Verification Factor</div><div className="text-2xl font-bold font-mono mt-1">{summary.meanVf.toFixed(2)}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Mean Accuracy Ratio</div><div className="mt-1.5"><TrafficLightBadge value={summary.meanAcc} mode="dqa_accuracy" decimals={1} /></div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Mean DQS Quality Index</div><div className="mt-1.5"><TrafficLightBadge value={summary.meanQi} decimals={1} /></div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Reporting Timeliness</div><div className="mt-1.5"><TrafficLightBadge value={summary.meanTime} decimals={1} /></div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Reporting Completeness</div><div className="mt-1.5"><TrafficLightBadge value={summary.meanComp} decimals={1} /></div></CardContent></Card>
      </div>

      {/* Full WHO DQA & 5-Domain DQS Form */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Plus className="h-4 w-4" /> New WHO DQA / DQS Facility Audit
          </CardTitle>
          <CardDescription>
            Green (95–105% Accuracy / ≥80% DQS Quality) · Amber (85–94% or 106–115% / 60–79%) · Red (&lt;85% or &gt;115% / &lt;60%).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="dqa-fac">Health Facility</Label>
              <Select value={facilityId} onValueChange={setFacilityId}>
                <SelectTrigger id="dqa-fac"><SelectValue placeholder="Select facility..." /></SelectTrigger>
                <SelectContent>
                  {facilities.slice(0, 300).map((f) => (
                    <SelectItem key={f.id} value={String(f.id)}>{f.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dqa-per">Assessment Period</Label>
              <Input id="dqa-per" value={assessmentPeriod} onChange={(e) => setAssessmentPeriod(e.target.value)} placeholder="2026-Q4" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dqa-ag">Tracer Antigen</Label>
              <Select value={antigen} onValueChange={setAntigen}>
                <SelectTrigger id="dqa-ag"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Penta1">Penta1 / DTP1</SelectItem>
                  <SelectItem value="Penta3">Penta3 / DTP3 (Primary WHO Tracer)</SelectItem>
                  <SelectItem value="MCV1">MCV1 / MR1</SelectItem>
                  <SelectItem value="MCV2">MCV2 / MR2</SelectItem>
                  <SelectItem value="BCG">BCG</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dqa-rec">1. Recounted Primary Register / Tally Doses</Label>
              <Input id="dqa-rec" type="number" min="0" value={recounted} onChange={(e) => setRecounted(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dqa-rep">2. Facility Monthly Report Doses</Label>
              <Input id="dqa-rep" type="number" min="0" value={reported} onChange={(e) => setReported(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dqa-dhis">3. District / DHIS2 Aggregated Doses</Label>
              <Input id="dqa-dhis" type="number" min="0" value={dhis2Doses} onChange={(e) => setDhis2Doses(e.target.value)} />
            </div>
          </div>

          {/* 5 WHO DQS Quality Domains */}
          <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                WHO DQS 5 System Quality Domains (0–100%)
              </span>
              <div className="flex items-center gap-2 text-xs">
                <span>Live Verification Factor: <strong className="font-mono">{liveMetrics.vf}</strong></span>
                <TrafficLightBadge value={liveMetrics.acc} mode="dqa_accuracy" decimals={1} />
                <span>Quality Index:</span>
                <TrafficLightBadge value={liveMetrics.qi} decimals={1} />
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="space-y-1"><Label className="text-xs">Recording (%)</Label><Input type="number" min="0" max="100" value={recordingScore} onChange={(e) => setRecordingScore(e.target.value)} /></div>
              <div className="space-y-1"><Label className="text-xs">Storage &amp; Reporting (%)</Label><Input type="number" min="0" max="100" value={storageReportingScore} onChange={(e) => setStorageReportingScore(e.target.value)} /></div>
              <div className="space-y-1"><Label className="text-xs">M&amp;E Use of Data (%)</Label><Input type="number" min="0" max="100" value={monitoringScore} onChange={(e) => setMonitoringScore(e.target.value)} /></div>
              <div className="space-y-1"><Label className="text-xs">Denominators (%)</Label><Input type="number" min="0" max="100" value={denominatorsScore} onChange={(e) => setDenominatorsScore(e.target.value)} /></div>
              <div className="space-y-1"><Label className="text-xs">System Design (%)</Label><Input type="number" min="0" max="100" value={systemDesignScore} onChange={(e) => setSystemDesignScore(e.target.value)} /></div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1"><Label className="text-xs">Reporting Timeliness (%)</Label><Input type="number" min="0" max="100" value={timeliness} onChange={(e) => setTimeliness(e.target.value)} /></div>
              <div className="space-y-1"><Label className="text-xs">Reporting Completeness (%)</Label><Input type="number" min="0" max="100" value={completeness} onChange={(e) => setCompleteness(e.target.value)} /></div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="dqa-find">Audit Findings</Label>
              <Textarea id="dqa-find" rows={2} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="Document tally sheet gaps, over/under-reporting causes..." />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dqa-act">Corrective Action Plan</Label>
              <Textarea id="dqa-act" rows={2} value={correctiveActions} onChange={(e) => setCorrectiveActions(e.target.value)} placeholder="Mentorship, register reconciliation, denominator update..." />
            </div>
          </div>

          <div className="flex justify-end">
            <Button disabled={!facilityId || createDqaMutation.isPending} onClick={() => createDqaMutation.mutate()}>
              Save WHO DQA Assessment
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Comparative Traffic-Light DQA League Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Comparative Facility DQA League Table</CardTitle>
          <CardDescription>All accuracy, quality index, timeliness, and completeness columns use WHO traffic-light colour coding.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading DQA assessments...</p>
          ) : dqaList.length === 0 ? (
            <p className="text-sm text-muted-foreground">No DQA assessments recorded yet. Submit your first facility audit above.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Period</th>
                  <th className="py-2 pr-3">Facility</th>
                  <th className="py-2 pr-3">Antigen</th>
                  <th className="py-2 pr-3">Recount / Report / DHIS2</th>
                  <th className="py-2 pr-3">VF</th>
                  <th className="py-2 pr-3">Accuracy %</th>
                  <th className="py-2 pr-3">DQS Quality %</th>
                  <th className="py-2 pr-3">Timeliness %</th>
                  <th className="py-2">Completeness %</th>
                </tr>
              </thead>
              <tbody>
                {dqaList.map((d) => (
                  <tr key={d.id} className="border-b last:border-none hover:bg-muted/20">
                    <td className="py-2.5 pr-3 font-medium">{d.assessmentPeriod}</td>
                    <td className="py-2.5 pr-3 font-medium">{facilityMap.get(Number(d.facilityId)) ?? `Facility #${d.facilityId}`}</td>
                    <td className="py-2.5 pr-3">{d.antigen}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs">
                      {d.recountedRegisterDoses} / {d.facilityReportedDoses} / {d.districtDhis2Doses ?? "—"}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{d.verificationFactor}</td>
                    <td className="py-2.5 pr-3">
                      <TrafficLightBadge value={Number(d.accuracyRatioPercent)} mode="dqa_accuracy" decimals={1} />
                    </td>
                    <td className="py-2.5 pr-3">
                      {d.qualityIndexScore != null ? <TrafficLightBadge value={Number(d.qualityIndexScore)} decimals={1} /> : "—"}
                    </td>
                    <td className="py-2.5 pr-3">
                      {d.timelinessPercent != null ? <TrafficLightBadge value={Number(d.timelinessPercent)} decimals={0} /> : "—"}
                    </td>
                    <td className="py-2.5">
                      {d.completenessPercent != null ? <TrafficLightBadge value={Number(d.completenessPercent)} decimals={0} /> : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
