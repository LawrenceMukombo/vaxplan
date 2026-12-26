import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { COUNTRY_CONFIGS, type CountryConfig } from "@/lib/countryConfig";
import { loadActiveTenant } from "@/lib/tenantCache";
import { setRuntimeCartoApiKey } from "@/lib/gis/basemapRegistry";

interface ActiveTenantLike {
  id?: string;
  code?: string;
  name?: string;
  countryCode?: string | null;
  settings?: {
    logoUrl?: string;
    faviconUrl?: string;
    brand?: {
      logoUrl?: string;
      faviconUrl?: string;
      primaryColor?: string;
      themeGradient?: string;
    };
  };
}

export interface ResolvedCountryBrand {
  countryCode: string;
  name: string;
  officialName: string;
  flagEmoji: string;
  logoUrl: string | null;
  faviconUrl: string;
  primaryColor: string;
  themeGradient: string;
  flagColors: string[];
}

export function resolveCountryBrand(tenant?: ActiveTenantLike | null): ResolvedCountryBrand {
  const rawCode = String(tenant?.countryCode || tenant?.code || "").toUpperCase();
  const cfg: CountryConfig | undefined = COUNTRY_CONFIGS[rawCode];
  const brandSettings = tenant?.settings?.brand;

  const logoUrl =
    brandSettings?.logoUrl ||
    tenant?.settings?.logoUrl ||
    cfg?.logoUrl ||
    cfg?.coatOfArmsUrl ||
    null;

  const faviconUrl =
    brandSettings?.faviconUrl ||
    tenant?.settings?.faviconUrl ||
    logoUrl ||
    "/favicon.png";

  const primaryColor = brandSettings?.primaryColor || cfg?.primaryColor || "#1a56db";
  const themeGradient =
    brandSettings?.themeGradient ||
    cfg?.themeGradient ||
    "linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 50%, #0284c7 100%)";

  const flagColors = cfg?.flagColors?.length ? cfg.flagColors : ["#1e3a8a", "#1d4ed8", "#0284c7"];

  return {
    countryCode: rawCode || "GLOBAL",
    name: cfg?.name || tenant?.name || "VaxPlan",
    officialName: tenant?.name || cfg?.officialName || "VaxPlan Immunization Platform",
    flagEmoji: cfg?.flagEmoji || "🌍",
    logoUrl,
    faviconUrl,
    primaryColor,
    themeGradient,
    flagColors,
  };
}

/**
 * Dynamically applies the active country's national color theme (CSS variables),
 * browser tab favicon (<link rel="icon"> & apple-touch-icon), and document.title.
 */
export function CountryThemeController() {
  const { data: activeTenant } = useQuery<ActiveTenantLike>({
    queryKey: ["/api/me/tenant"],
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    const effective = activeTenant ?? (loadActiveTenant() as ActiveTenantLike | null);
    const brand = resolveCountryBrand(effective);
    const savedCartoKey = (effective?.settings as any)?.gis?.cartoApiKey;
    if (savedCartoKey) {
      setRuntimeCartoApiKey(savedCartoKey);
    }

    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.style.setProperty("--country-primary", brand.primaryColor);
    root.style.setProperty("--country-gradient", brand.themeGradient);
    brand.flagColors.forEach((hex, idx) => {
      root.style.setProperty(`--country-flag-${idx + 1}`, hex);
    });

    // Update page title with official country/ministry branding
    if (effective?.name) {
      document.title = `VaxPlan · ${brand.officialName}`;
    }

    // Dynamically update browser favicon & apple-touch-icon
    const updateIconLink = (rel: string, href: string) => {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement("link");
        link.rel = rel;
        document.head.appendChild(link);
      }
      if (link.getAttribute("href") !== href) {
        link.href = href;
      }
    };

    updateIconLink("icon", brand.faviconUrl);
    updateIconLink("apple-touch-icon", brand.faviconUrl);
  }, [activeTenant]);

  return null;
}
