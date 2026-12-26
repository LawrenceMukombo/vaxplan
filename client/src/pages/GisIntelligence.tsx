import { useState, useMemo, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TrafficLightBadge } from "@/components/TrafficLightBadge";
import { GeoCascadeFilter } from "@/components/GeoCascadeFilter";
import {
  evaluateSeasonalAccessibility,
  evaluateWhoLqasLot,
  type TransportMode,
  type TerrainBarrier,
} from "@shared/seasonalAccessibility";
import {
  computeBBoxFromPoints,
  predownloadOfflineTiles,
  type TileDownloadProgress,
} from "@/lib/offlineTileDownloader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Map,
  Target,
  Compass,
  ClipboardCheck,
  Download,
  AlertTriangle,
  CheckCircle2,
  HardDriveDownload,
  Sparkles,
} from "lucide-react";

export default function GisIntelligence({
  defaultTab = "voronoi",
}: {
  defaultTab?: "voronoi" | "outreach" | "seasonal" | "lqas";
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: districts = [] } = useQuery<any[]>({ queryKey: ["/api/districts"] });
  const { data: facilities = [] } = useQuery<any[]>({ queryKey: ["/api/facilities"] });
  const { data: readinessList = [] } = useQuery<any[]>({ queryKey: ["/api/sia/readiness"] });
  const { data: lqasList = [] } = useQuery<any[]>({ queryKey: ["/api/sia/lqas"] });

  const [geoProvinceId, setGeoProvinceId] = useState<number | null>(null);
  const [geoDistrictId, setGeoDistrictId] = useState<number | null>(null);
  const [geoFacilityId, setGeoFacilityId] = useState<number | null>(null);
  const [geoCommunityId, setGeoCommunityId] = useState<number | null>(null);
  const [geoVillageId, setGeoVillageId] = useState<number | null>(null);
  const selectedDistrictId = geoDistrictId ? String(geoDistrictId) : "";

  // ─── Tab 1: Auto-Catchments (PostGIS Voronoi) & Collision Auto-Repair ──────
  const [voronoiResult, setVoronoiResult] = useState<any>(null);
  const [collisionResult, setCollisionResult] = useState<any>(null);

  const collisionMutation = useMutation({
    mutationFn: async (dryRun: boolean) =>
      (await apiRequest("POST", "/api/gis/polygons/auto-resolve-collisions", { dryRun })) as any,
    onSuccess: (res: any, dryRun: boolean) => {
      const data = res?.data ?? res;
      setCollisionResult(data);
      toast({
        title: dryRun ? "Polygon Collision Scan Complete" : "Polygon Collisions Auto-Repaired",
        description: dryRun
          ? `Found ${data.collisionsFound} overlapping polygon pair(s) totaling ${data.totalOverlapAreaKm2} km².`
          : `Automatically repaired ${data.polygonsRepaired} overlapping polygon(s) using PostGIS ST_Difference.`,
      });
    },
    onError: (err: any) => {
      toast({ title: "Collision Check Failed", description: err.message, variant: "destructive" });
    },
  });
  const voronoiMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/gis/catchments/auto-delineate", {
        districtId: Number(selectedDistrictId),
      })) as any,
    onSuccess: (res: any) => {
      setVoronoiResult(res?.data ?? res);
      toast({
        title: "Voronoi Catchments Generated",
        description: `Delineated ${(res?.data?.features ?? []).length} facility catchment polygons.`,
      });
    },
    onError: (err: any) => {
      toast({ title: "Auto-Delineation Failed", description: err.message, variant: "destructive" });
    },
  });

  const handleDownloadVoronoiGeoJson = () => {
    if (!voronoiResult) return;
    const blob = new Blob([JSON.stringify(voronoiResult, null, 2)], { type: "application/geo+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vaxplan-voronoi-catchments-district-${selectedDistrictId}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── Tab 2: Optimal Outreach Site Placement ────────────────────────────────
  const [maxSites, setMaxSites] = useState("5");
  const [minDistKm, setMinDistKm] = useState("5");
  const [outreachResult, setOutreachResult] = useState<any>(null);

  const outreachMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/gis/outreach/optimize", {
        districtId: Number(selectedDistrictId),
        maxSites: Number(maxSites) || 5,
        minDistanceKm: Number(minDistKm) || 5,
      })) as any,
    onSuccess: (res: any) => {
      setOutreachResult(res?.data ?? res);
      toast({
        title: "Optimal Outreach Sites Computed",
        description: `Identified ${(res?.data?.recommendedSites ?? []).length} high-impact outreach locations.`,
      });
    },
    onError: (err: any) => {
      toast({ title: "Optimization Failed", description: err.message, variant: "destructive" });
    },
  });

  // ─── Tab 3: Seasonal Accessibility & Offline Tile Pre-Download ─────────────
  const [transportMode, setTransportMode] = useState<TransportMode>("walking");
  const [terrainBarrier, setTerrainBarrier] = useState<TerrainBarrier>("flat");
  const [accessResult, setAccessResult] = useState<any>(null);

  // Offline quick simulator (works 100% offline even without server call)
  const [simDistKm, setSimDistKm] = useState("8");
  const offlineSim = useMemo(
    () =>
      evaluateSeasonalAccessibility({
        distanceKm: Number(simDistKm) || 0,
        transportMode,
        terrainBarrier,
      }),
    [simDistKm, transportMode, terrainBarrier],
  );

  const accessibilityMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/gis/accessibility/seasonal", {
        districtId: Number(selectedDistrictId),
        transportMode,
        terrainBarrier,
      })) as any,
    onSuccess: (res: any) => {
      setAccessResult(res?.data ?? res);
    },
    onError: (err: any) => {
      toast({ title: "Accessibility Evaluation Failed", description: err.message, variant: "destructive" });
    },
  });

  // District Offline Map Tile Pre-Downloader
  const [tileProgress, setTileProgress] = useState<TileDownloadProgress | null>(null);
  const [downloadingTiles, setDownloadingTiles] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const handlePredownloadTiles = async () => {
    const distFacilities = facilities.filter((f) => String(f.districtId) === selectedDistrictId);
    const bbox = computeBBoxFromPoints(distFacilities.length > 0 ? distFacilities : facilities.slice(0, 50));
    if (!bbox) {
      toast({ title: "No Coordinates Found", description: "Select a district with geocoded facilities first.", variant: "destructive" });
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setDownloadingTiles(true);
    try {
      const result = await predownloadOfflineTiles({
        bbox,
        minZoom: 9,
        maxZoom: 13,
        maxTiles: 300,
        signal: ctrl.signal,
        onProgress: (p) => setTileProgress(p),
      });
      toast({
        title: result.cancelled ? "Tile Download Cancelled" : "Offline Map Tiles Cached",
        description: `Cached ${result.completed}/${result.total} tiles (~${(result.bytesEstimated / 1024 / 1024).toFixed(1)} MB) for offline field use.`,
      });
    } finally {
      setDownloadingTiles(false);
    }
  };

  // ─── Tab 4: SIA Readiness & WHO LQAS/RCA ───────────────────────────────────
  const [campaignName, setCampaignName] = useState("2026 Measles-Rubella SIA");
  const [lotName, setLotName] = useState("");
  const [childrenSampled, setChildrenSampled] = useState("60");
  const [childrenVaccinated, setChildrenVaccinated] = useState("57");
  const [thresholdMaxUnvax, setThresholdMaxUnvax] = useState("3");

  const lqasPreview = useMemo(
    () =>
      evaluateWhoLqasLot({
        childrenSampled: Number(childrenSampled) || 60,
        childrenVaccinated: Number(childrenVaccinated) || 0,
        decisionThresholdMaxUnvaccinated: Number(thresholdMaxUnvax) || 3,
      }),
    [childrenSampled, childrenVaccinated, thresholdMaxUnvax],
  );

  const createLqasMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/sia/lqas", {
        districtId: selectedDistrictId ? Number(selectedDistrictId) : null,
        campaignName: campaignName.trim(),
        lotName: lotName.trim(),
        assessmentType: "lqas",
        clustersSampled: 6,
        childrenSampled: Number(childrenSampled) || 60,
        childrenVaccinated: Number(childrenVaccinated) || 0,
        decisionThresholdMaxUnvaccinated: Number(thresholdMaxUnvax) || 3,
      })) as any,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sia/lqas"] });
      setLotName("");
      toast({ title: "WHO LQAS Lot Recorded", description: `Result: ${lqasPreview.passStatus.toUpperCase()} (${lqasPreview.coveragePercent}%).` });
    },
    onError: (err: any) => {
      toast({ title: "Failed to save LQAS Lot", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      <div className="space-y-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" aria-hidden="true" />
            GIS Spatial Intelligence &amp; SIA Verification
          </h1>
          <p className="text-sm text-muted-foreground">
            PostGIS Voronoi auto-catchments, zero-dose outreach placement optimization, seasonal travel-time friction, offline map tiles, and WHO LQAS.
          </p>
        </div>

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
              testIdPrefix="gis-intel-geo"
            />
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList className="grid w-full grid-cols-2 lg:grid-cols-4">
          <TabsTrigger value="voronoi" className="gap-1.5"><Map className="h-4 w-4" /> Auto-Catchments</TabsTrigger>
          <TabsTrigger value="outreach" className="gap-1.5"><Target className="h-4 w-4" /> Outreach Optimizer</TabsTrigger>
          <TabsTrigger value="seasonal" className="gap-1.5"><Compass className="h-4 w-4" /> Seasonal &amp; Offline Tiles</TabsTrigger>
          <TabsTrigger value="lqas" className="gap-1.5"><ClipboardCheck className="h-4 w-4" /> SIA WHO LQAS ({lqasList.length})</TabsTrigger>
        </TabsList>

        {/* ─── TAB 1: VORONOI AUTO-CATCHMENTS ──────────────────────────────── */}
        <TabsContent value="voronoi" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1-Click PostGIS Voronoi Catchment Delineation</CardTitle>
              <CardDescription>
                Generates non-overlapping facility catchment polygons clipped to the district boundary with rolled-up village counts and population.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Button disabled={!selectedDistrictId || voronoiMutation.isPending} onClick={() => voronoiMutation.mutate()}>
                Generate District Catchments
              </Button>
              {voronoiResult && (
                <Button variant="outline" onClick={handleDownloadVoronoiGeoJson} className="gap-1.5">
                  <Download className="h-4 w-4" /> Export GeoJSON ({voronoiResult.features?.length ?? 0} polygons)
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Automatic Polygon Collision Detection &amp; Repair</CardTitle>
              <CardDescription>
                Scans tenant catchment polygons for overlaps and self-intersections, and automatically trims collisions non-destructively via PostGIS ST_MakeValid + ST_Difference.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" disabled={collisionMutation.isPending} onClick={() => collisionMutation.mutate(true)}>
                  Scan for Polygon Collisions
                </Button>
                <Button disabled={collisionMutation.isPending} onClick={() => collisionMutation.mutate(false)}>
                  Auto-Fix All Collisions
                </Button>
              </div>
              {collisionResult && (
                <div className="rounded-lg border p-3 text-sm bg-muted/30 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Mode: <strong>{collisionResult.dryRun ? "Preview Scan" : "Auto-Repaired"}</strong> · Collisions:{" "}
                    <strong>{collisionResult.collisionsFound}</strong> · Repaired:{" "}
                    <strong>{collisionResult.polygonsRepaired}</strong> · Overlap Area:{" "}
                    <strong>{collisionResult.totalOverlapAreaKm2} km²</strong>
                  </span>
                  <Badge variant={collisionResult.collisionsFound === 0 || !collisionResult.dryRun ? "outline" : "destructive"}>
                    {collisionResult.collisionsFound === 0 ? "Clean Topology" : collisionResult.dryRun ? "Overlaps Detected" : "Resolved"}
                  </Badge>
                </div>
              )}
            </CardContent>
          </Card>

          {voronoiResult?.features && (
            <Card>
              <CardHeader><CardTitle className="text-base">Delineated Catchments ({voronoiResult.features.length})</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Facility</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Area (km²)</th>
                      <th className="py-2 pr-3">Villages Inside</th>
                      <th className="py-2">Est. Population</th>
                    </tr>
                  </thead>
                  <tbody>
                    {voronoiResult.features.map((f: any) => (
                      <tr key={f.properties.facilityId} className="border-b last:border-none">
                        <td className="py-2 pr-3 font-medium">{f.properties.facilityName}</td>
                        <td className="py-2 pr-3 capitalize">{f.properties.facilityType}</td>
                        <td className="py-2 pr-3 font-mono">{f.properties.areaKm2}</td>
                        <td className="py-2 pr-3 font-mono">{f.properties.villageCount}</td>
                        <td className="py-2 font-mono">{Number(f.properties.estimatedPopulation).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ─── TAB 2: OPTIMAL OUTREACH PLACEMENT ───────────────────────────── */}
        <TabsContent value="outreach" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Zero-Dose Weighted Outreach Site Placement Engine</CardTitle>
              <CardDescription>
                Clusters unserved communities beyond the fixed-site threshold to recommend optimal GPS coordinates for new outreach posts.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-3 gap-4 items-end">
              <div className="space-y-1.5">
                <Label htmlFor="opt-sites">Max New Outreach Sites</Label>
                <Input id="opt-sites" type="number" min="1" max="25" value={maxSites} onChange={(e) => setMaxSites(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="opt-dist">Unserved Threshold (km)</Label>
                <Input id="opt-dist" type="number" min="1" max="50" value={minDistKm} onChange={(e) => setMinDistKm(e.target.value)} />
              </div>
              <Button disabled={!selectedDistrictId || outreachMutation.isPending} onClick={() => outreachMutation.mutate()}>
                Compute Optimal Sites
              </Button>
            </CardContent>
          </Card>

          {outreachResult && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Recommended Outreach Locations ({outreachResult.recommendedSites?.length ?? 0} sites covering {outreachResult.unservedVillageCount} unserved villages)
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Rank</th>
                      <th className="py-2 pr-3">Anchor Settlement</th>
                      <th className="py-2 pr-3">Optimal GPS</th>
                      <th className="py-2 pr-3">Villages</th>
                      <th className="py-2 pr-3">Est. Zero-Dose</th>
                      <th className="py-2 pr-3">Avg / Max Access</th>
                      <th className="py-2">Strategy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(outreachResult.recommendedSites || []).map((s: any) => (
                      <tr key={s.rank} className="border-b last:border-none">
                        <td className="py-2 pr-3 font-bold">#{s.rank}</td>
                        <td className="py-2 pr-3 font-medium">{s.anchorVillageName}</td>
                        <td className="py-2 pr-3 font-mono text-xs">{s.latitude}, {s.longitude}</td>
                        <td className="py-2 pr-3 font-mono">{s.coveredVillageCount}</td>
                        <td className="py-2 pr-3 font-mono font-semibold text-destructive">{s.estimatedZeroDose}</td>
                        <td className="py-2 pr-3 font-mono">{s.avgAccessDistanceKm} / {s.maxAccessDistanceKm} km</td>
                        <td className="py-2"><Badge variant={s.recommendedStrategy === "mobile_htr" ? "destructive" : "secondary"}>{s.recommendedStrategy}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ─── TAB 3: SEASONAL ACCESSIBILITY & OFFLINE TILES ───────────────── */}
        <TabsContent value="seasonal" className="space-y-4 mt-4">
          <div className="grid lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Seasonal Travel-Time &amp; Cut-Off Model (Offline-Ready)</CardTitle>
                <CardDescription>Evaluate dry vs. rainy season travel impedance and WHO strategy classification.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="sim-dist">Distance (km)</Label>
                    <Input id="sim-dist" type="number" min="0" step="0.5" value={simDistKm} onChange={(e) => setSimDistKm(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sim-mode">Transport Mode</Label>
                    <Select value={transportMode} onValueChange={(v) => setTransportMode(v as TransportMode)}>
                      <SelectTrigger id="sim-mode"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="walking">Walking (4 km/h)</SelectItem>
                        <SelectItem value="bicycle">Bicycle (10 km/h)</SelectItem>
                        <SelectItem value="motorbike">Motorbike (25 km/h)</SelectItem>
                        <SelectItem value="vehicle_4x4">4x4 Vehicle (35 km/h)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sim-terrain">Terrain / Barrier</Label>
                    <Select value={terrainBarrier} onValueChange={(v) => setTerrainBarrier(v as TerrainBarrier)}>
                      <SelectTrigger id="sim-terrain"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="flat">Flat / Open</SelectItem>
                        <SelectItem value="hilly">Hilly</SelectItem>
                        <SelectItem value="mountainous">Mountainous</SelectItem>
                        <SelectItem value="river_crossing">River Crossing</SelectItem>
                        <SelectItem value="floodplain">Seasonal Floodplain</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="rounded-lg border p-3 bg-muted/30 space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span>Dry / Rainy Travel Time:</span>
                    <span className="font-mono font-semibold">{offlineSim.drySeasonMinutes} min / {offlineSim.rainySeasonMinutes} min</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>WHO Strategy:</span>
                    <Badge variant={offlineSim.rainyCutOffRisk ? "destructive" : "secondary"}>{offlineSim.recommendedStrategy}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{offlineSim.rationale}</p>
                </div>

                <Button disabled={!selectedDistrictId || accessibilityMutation.isPending} onClick={() => accessibilityMutation.mutate()}>
                  Run Full District Seasonal Audit
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <HardDriveDownload className="h-4 w-4" /> District Offline Map Tile Pre-Downloader
                </CardTitle>
                <CardDescription>
                  Pre-cache raster basemap tiles (zoom 9–13, capped at 300 tiles) into the Service Worker cache before field deployment.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button disabled={downloadingTiles} onClick={handlePredownloadTiles}>
                    {downloadingTiles ? "Caching Tiles..." : "Pre-Download District Tiles"}
                  </Button>
                  {downloadingTiles && (
                    <Button variant="outline" onClick={() => abortRef.current?.abort()}>Cancel</Button>
                  )}
                </div>
                {tileProgress && (
                  <div className="space-y-2">
                    <Progress value={tileProgress.total > 0 ? Math.round((tileProgress.completed / tileProgress.total) * 100) : 0} />
                    <div className="text-xs text-muted-foreground flex justify-between">
                      <span>{tileProgress.completed} / {tileProgress.total} tiles cached ({tileProgress.failed} failed)</span>
                      <span>~{(tileProgress.bytesEstimated / 1024 / 1024).toFixed(1)} MB</span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {accessResult?.villages && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  District Accessibility Summary — {accessResult.rainyCutOffCount} Rainy-Season Cut-Off Villages
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Village</th>
                      <th className="py-2 pr-3">Distance</th>
                      <th className="py-2 pr-3">Dry / Rainy</th>
                      <th className="py-2 pr-3">Strategy</th>
                      <th className="py-2">Cut-Off Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accessResult.villages.slice(0, 40).map((v: any) => (
                      <tr key={v.villageId} className="border-b last:border-none">
                        <td className="py-2 pr-3 font-medium">{v.villageName}</td>
                        <td className="py-2 pr-3 font-mono">{v.distanceKm} km</td>
                        <td className="py-2 pr-3 font-mono">{v.drySeasonMinutes}m / {v.rainySeasonMinutes}m</td>
                        <td className="py-2 pr-3"><Badge variant="outline">{v.recommendedStrategy}</Badge></td>
                        <td className="py-2">
                          {v.rainyCutOffRisk ? (
                            <Badge variant="destructive" className="gap-1"><AlertTriangle className="h-3 w-3" /> Cut-Off</Badge>
                          ) : (
                            <Badge variant="outline" className="gap-1 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Accessible</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ─── TAB 4: SIA WHO LQAS / RCA ───────────────────────────────────── */}
        <TabsContent value="lqas" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Record WHO LQAS Campaign Lot (n=60, 6 Clusters × 10)</CardTitle>
              <CardDescription>
                Automatic statistical decision rule: ≤3 unvaccinated = PASS (90% threshold); 4–8 = INTERMEDIATE; ≥9 = FAIL (Mandatory Mop-Up).
                Persisted in PostgreSQL ({readinessList.length} readiness records, {lqasList.length} LQAS lots).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
              <div className="space-y-1.5">
                <Label htmlFor="lqas-camp">Campaign Name</Label>
                <Input id="lqas-camp" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lqas-lot">Lot / Sub-District Name</Label>
                <Input id="lqas-lot" value={lotName} onChange={(e) => setLotName(e.target.value)} placeholder="e.g. Chibombo Central Lot A" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lqas-sampled">Children Sampled</Label>
                <Input id="lqas-sampled" type="number" min="1" value={childrenSampled} onChange={(e) => setChildrenSampled(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lqas-vax">Finger-Marked / Vaccinated</Label>
                <Input id="lqas-vax" type="number" min="0" value={childrenVaccinated} onChange={(e) => setChildrenVaccinated(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lqas-thresh">Max Unvaccinated Threshold</Label>
                <Input id="lqas-thresh" type="number" min="0" value={thresholdMaxUnvax} onChange={(e) => setThresholdMaxUnvax(e.target.value)} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="text-muted-foreground">Live Decision</div>
                  <Badge variant={lqasPreview.passStatus === "pass" ? "outline" : "destructive"}>
                    {lqasPreview.passStatus.toUpperCase()} ({lqasPreview.coveragePercent}%)
                  </Badge>
                </div>
                <Button disabled={!lotName.trim() || createLqasMutation.isPending} onClick={() => createLqasMutation.mutate()}>
                  Save LQAS Lot
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Persisted WHO LQAS Lots</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {lqasList.length === 0 ? (
                <p className="text-sm text-muted-foreground">No LQAS lots recorded yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Campaign</th>
                      <th className="py-2 pr-3">Lot</th>
                      <th className="py-2 pr-3">Vaccinated / Sampled</th>
                      <th className="py-2 pr-3">Unvaccinated</th>
                      <th className="py-2 pr-3">Coverage</th>
                      <th className="py-2">Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lqasList.map((l) => (
                      <tr key={l.id} className="border-b last:border-none">
                        <td className="py-2 pr-3">{l.campaignName}</td>
                        <td className="py-2 pr-3 font-medium">{l.lotName}</td>
                        <td className="py-2 pr-3 font-mono">{l.childrenVaccinated} / {l.childrenSampled}</td>
                        <td className="py-2 pr-3 font-mono">{l.childrenUnvaccinated}</td>
                        <td className="py-2 pr-3"><TrafficLightBadge value={Number(l.coveragePercent)} decimals={1} /></td>
                        <td className="py-2">
                          <Badge variant={l.passStatus === "pass" ? "outline" : "destructive"}>
                            {String(l.passStatus).toUpperCase()}{l.mopUpRequired ? " · MOP-UP" : ""}
                          </Badge>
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
