import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { COUNTRY_CONFIGS } from "@/lib/countryConfig";
import { resolveCountryBrand } from "@/components/CountryThemeController";
import { setRuntimeCartoApiKey } from "@/lib/gis/basemapRegistry";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Palette, KeyRound, Eye, EyeOff, Save, Sparkles } from "lucide-react";

export function CountryBrandingSettingsCard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: tenant } = useQuery<any>({ queryKey: ["/api/me/tenant"] });

  const resolved = resolveCountryBrand(tenant);

  const [color1, setColor1] = useState(resolved.flagColors[0] || "#166534");
  const [color2, setColor2] = useState(resolved.flagColors[1] || "#15803d");
  const [color3, setColor3] = useState(resolved.flagColors[2] || "#ea580c");
  const [logoUrl, setLogoUrl] = useState(resolved.logoUrl || "");
  const [faviconUrl, setFaviconUrl] = useState(resolved.faviconUrl || "/favicon.png");
  const [cartoKey, setCartoKey] = useState("");
  const [showCartoKey, setShowCartoKey] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    const b = resolveCountryBrand(tenant);
    const savedBrand = tenant.settings?.brand;
    setColor1(savedBrand?.flagColors?.[0] || b.flagColors[0] || "#166534");
    setColor2(savedBrand?.flagColors?.[1] || b.flagColors[1] || "#15803d");
    setColor3(savedBrand?.flagColors?.[2] || b.flagColors[2] || b.flagColors[0] || "#ea580c");
    setLogoUrl(savedBrand?.logoUrl || tenant.settings?.logoUrl || b.logoUrl || "");
    setFaviconUrl(savedBrand?.faviconUrl || tenant.settings?.faviconUrl || b.faviconUrl || "/favicon.png");
    const savedCarto = tenant.settings?.gis?.cartoApiKey || "";
    setCartoKey(savedCarto);
    if (savedCarto) setRuntimeCartoApiKey(savedCarto);
  }, [tenant]);

  const previewGradient = `linear-gradient(135deg, ${color1} 0%, ${color2} 50%, ${color3} 100%)`;

  const applyCountryPreset = (code: string) => {
    const cfg = COUNTRY_CONFIGS[code];
    if (!cfg) return;
    setColor1(cfg.flagColors[0] || cfg.primaryColor);
    setColor2(cfg.flagColors[1] || cfg.primaryColor);
    setColor3(cfg.flagColors[2] || cfg.flagColors[0] || cfg.primaryColor);
    if (cfg.logoUrl) setLogoUrl(cfg.logoUrl);
    if (cfg.coatOfArmsUrl || cfg.logoUrl) setFaviconUrl(cfg.coatOfArmsUrl || cfg.logoUrl || "/favicon.png");
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const existingSettings = tenant?.settings && typeof tenant.settings === "object" ? tenant.settings : {};
      const nextSettings = {
        ...existingSettings,
        logoUrl: logoUrl.trim() || undefined,
        faviconUrl: faviconUrl.trim() || undefined,
        brand: {
          ...(existingSettings.brand || {}),
          primaryColor: color1,
          themeGradient: previewGradient,
          flagColors: [color1, color2, color3],
          logoUrl: logoUrl.trim() || undefined,
          faviconUrl: faviconUrl.trim() || undefined,
        },
        gis: {
          ...(existingSettings.gis || {}),
          cartoApiKey: cartoKey.trim() || undefined,
        },
      };
      return apiRequest("PATCH", "/api/me/tenant", { settings: nextSettings });
    },
    onSuccess: () => {
      setRuntimeCartoApiKey(cartoKey.trim() || null);
      queryClient.invalidateQueries({ queryKey: ["/api/me/tenant"] });
      toast({
        title: "Country Branding & CARTO Settings Saved",
        description: "National color theme, logo, favicon, and CARTO basemap key are now active.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Save Failed", description: err?.message || "Could not update country branding", variant: "destructive" });
    },
  });

  return (
    <Card className="border-primary/20 shadow-sm" data-testid="card-country-branding-settings">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Palette className="h-5 w-5 text-primary" />
          Country National Theme, Logo, Favicon &amp; CARTO Basemap Key
        </CardTitle>
        <CardDescription>
          Customize your country&apos;s national color gradient, Ministry logo / coat of arms, browser tab favicon, and authenticated CARTO Basemap API key.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Live Top-Bar Preview */}
        <div className="rounded-xl overflow-hidden border shadow-xs">
          <div className="px-4 py-2.5 text-white flex items-center justify-between gap-3" style={{ backgroundImage: previewGradient }}>
            <div className="flex items-center gap-2.5">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Country logo preview"
                  className="h-7 w-7 rounded bg-white/95 object-contain p-0.5 shadow-xs"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                />
              ) : (
                <span className="text-base">{resolved.flagEmoji}</span>
              )}
              <div className="text-xs">
                <div className="font-bold leading-tight">VaxPlan · {tenant?.name || resolved.officialName}</div>
                <div className="text-white/85 text-[10px]">Live National Color Gradient &amp; Emblem Preview</div>
              </div>
            </div>
            <span className="text-[10px] bg-black/25 px-2 py-0.5 rounded-full">Preview</span>
          </div>
        </div>

        {/* 1-Click National Presets */}
        <div className="space-y-1.5">
          <Label className="text-xs flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Quick National Color &amp; Coat-of-Arms Presets
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {Object.values(COUNTRY_CONFIGS).map((c) => (
              <Button
                key={c.code}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={() => applyCountryPreset(c.code)}
              >
                <span>{c.flagEmoji}</span>
                <span>{c.name}</span>
              </Button>
            ))}
          </div>
        </div>

        {/* National Flag Colors */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="brand-c1" className="text-xs">Primary National Color</Label>
            <div className="flex items-center gap-2">
              <input id="brand-c1" type="color" value={color1} onChange={(e) => setColor1(e.target.value)} className="h-9 w-12 rounded border cursor-pointer" />
              <Input value={color1} onChange={(e) => setColor1(e.target.value)} className="font-mono text-xs" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="brand-c2" className="text-xs">Secondary Gradient Color</Label>
            <div className="flex items-center gap-2">
              <input id="brand-c2" type="color" value={color2} onChange={(e) => setColor2(e.target.value)} className="h-9 w-12 rounded border cursor-pointer" />
              <Input value={color2} onChange={(e) => setColor2(e.target.value)} className="font-mono text-xs" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="brand-c3" className="text-xs">Accent Gradient Color</Label>
            <div className="flex items-center gap-2">
              <input id="brand-c3" type="color" value={color3} onChange={(e) => setColor3(e.target.value)} className="h-9 w-12 rounded border cursor-pointer" />
              <Input value={color3} onChange={(e) => setColor3(e.target.value)} className="font-mono text-xs" />
            </div>
          </div>
        </div>

        {/* Logo & Favicon URLs */}
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="brand-logo" className="text-xs">Country Logo / Coat of Arms URL</Label>
            <Input
              id="brand-logo"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="/zambia-coat-of-arms.png or https://..."
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="brand-favicon" className="text-xs">Browser Tab Favicon URL</Label>
            <Input
              id="brand-favicon"
              value={faviconUrl}
              onChange={(e) => setFaviconUrl(e.target.value)}
              placeholder="/zambia-coat-of-arms.png or /favicon.png"
            />
          </div>
        </div>

        {/* CARTO Basemap API Key */}
        <div className="rounded-xl border bg-muted/20 p-4 space-y-2">
          <Label htmlFor="brand-carto-key" className="text-xs font-semibold flex items-center gap-1.5">
            <KeyRound className="h-4 w-4 text-primary" /> CARTO Basemap API Key (Authenticated Maps)
          </Label>
          <p className="text-[11px] text-muted-foreground">
            Paste your CARTO API key here to enable authenticated CARTO Positron &amp; Voyager basemaps for this country tenant (stored in tenant settings, never committed to source code).
          </p>
          <div className="flex items-center gap-2">
            <Input
              id="brand-carto-key"
              type={showCartoKey ? "text" : "password"}
              value={cartoKey}
              onChange={(e) => setCartoKey(e.target.value)}
              placeholder="Enter CARTO API key..."
              className="font-mono text-xs"
              autoComplete="off"
            />
            <Button type="button" variant="outline" size="icon" onClick={() => setShowCartoKey((v) => !v)} aria-label="Toggle CARTO key visibility">
              {showCartoKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="gap-1.5">
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? "Saving..." : "Save Country Branding & CARTO Key"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
