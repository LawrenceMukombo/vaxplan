import { useMemo, useDeferredValue } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapView } from "@/components/MapView";
import type { Facility, Village } from "@shared/schema";
import { offlineDb } from "../lib/offlineDb";
import { loadActiveTenant } from "../lib/tenantCache";
import { useAuth } from "@/hooks/useAuth";

interface PublicTenant {
  id: string;
  code: string;
  name: string;
  countryCode?: string | null;
  settings?: {
    isDemo?: boolean;
    mapCenter?: [number, number];
    mapZoom?: number;
  };
}

interface MyTenant { id: string }

const FALLBACK_CENTER: [number, number] = [-6.0, 147.0];
const FALLBACK_ZOOM = 6;

export default function MapPage() {
  const isOnline = typeof navigator === "undefined" ? true : navigator.onLine;

  // Updated queries with offline fallbacks to Dexie local DB & optimal caching:
  const { data: activeTenantInfo } = useQuery<MyTenant>({
    queryKey: ["/api/me/tenant"],
    queryFn: async () => {
      if (!navigator.onLine) {
        const cached = localStorage.getItem("vaxplan_active_tenant");
        if (cached) return JSON.parse(cached);
        return { id: "default" };
      }
      const res = await fetch("/api/me/tenant");
      if (!res.ok) throw new Error("Failed to fetch tenant");
      const data = await res.json();
      localStorage.setItem("vaxplan_active_tenant", JSON.stringify(data));
      return data;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const { data: tenants } = useQuery<PublicTenant[]>({
    queryKey: ["/api/public/tenants"],
    queryFn: async () => {
      if (!navigator.onLine) {
        const cached = localStorage.getItem("vaxplan_active_tenant");
        if (cached) return [JSON.parse(cached)];
        return [];
      }
      const res = await fetch("/api/public/tenants");
      if (!res.ok) throw new Error("Failed to fetch public tenants");
      return res.json();
    },
    staleTime: 10 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  });

  const { user } = useAuth();

  const { data: facilities } = useQuery<Facility[]>({
    queryKey: ["/api/facilities", "tenant", activeTenantInfo?.id, "with-neighbors"],
    queryFn: async () => {
      if (!navigator.onLine) {
        const _tid = loadActiveTenant()?.id;
        return (_tid
          ? offlineDb.facilities.where("tenantId").equals(_tid).toArray()
          : offlineDb.facilities.toArray()) as any;
      }
      const res = await fetch("/api/facilities?includeNeighbors=true", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!activeTenantInfo?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const { data: villages = [] } = useQuery<Village[]>({
    queryKey: ["/api/villages/summary", "tenant", activeTenantInfo?.id],
    queryFn: async () => {
      if (!navigator.onLine) {
        const _tid = loadActiveTenant()?.id;
        // Cap initial offline village hydration to 2,500 records so low-end devices never freeze
        const collection = _tid
          ? offlineDb.villages.where("tenantId").equals(_tid).limit(2500)
          : offlineDb.villages.limit(2500);
        return (await collection.toArray()) as any;
      }
      // When online, MapView automatically fetches viewport-bounded communities
      // via /api/map/features on demand. Skipping the full 74,000+ national download
      // here prevents 25MB+ JSON payloads and eliminates browser main-thread freezes.
      return [];
    },
    enabled: !isOnline && !!activeTenantInfo?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const deferredVillages = useDeferredValue(villages);

  const activeTenant = useMemo(
    () => tenants?.find((t) => t.id === activeTenantInfo?.id),
    [tenants, activeTenantInfo?.id]
  );
  const tenantCenter = activeTenant?.settings?.mapCenter;
  const tenantZoom = activeTenant?.settings?.mapZoom;

  const scopedFacilities = useMemo(
    () => (facilities ?? []).filter(
      (facility) => !facility.tenantId || facility.tenantId === activeTenantInfo?.id
    ),
    [facilities, activeTenantInfo?.id]
  );

  const scopedVillages = useMemo(
    () => (deferredVillages ?? []).filter(
      (village) => !village.tenantId || village.tenantId === activeTenantInfo?.id
    ),
    [deferredVillages, activeTenantInfo?.id]
  );

  const { center, zoom } = useMemo(() => {
    // If logged in as HF user, center directly on their assigned facility
    if (user?.facilityId) {
      const ownFac = scopedFacilities.find((f) => Number(f.id) === Number(user.facilityId));
      if (ownFac && ownFac.latitude != null && ownFac.longitude != null && !isNaN(Number(ownFac.latitude)) && !isNaN(Number(ownFac.longitude))) {
        return {
          center: [Number(ownFac.latitude), Number(ownFac.longitude)] as [number, number],
          zoom: 12,
        };
      }
    }

    const facilityCoords = scopedFacilities.filter(
      (f) => f.latitude !== null && f.longitude !== null && !isNaN(Number(f.latitude)) && !isNaN(Number(f.longitude))
    );

    let calculatedCenter: [number, number] = tenantCenter ?? FALLBACK_CENTER;
    let calculatedZoom: number = tenantZoom ?? FALLBACK_ZOOM;

    if (facilityCoords.length > 0) {
      const avgLat =
        facilityCoords.reduce((s, f) => s + Number(f.latitude), 0) /
        facilityCoords.length;
      const avgLng =
        facilityCoords.reduce((s, f) => s + Number(f.longitude), 0) /
        facilityCoords.length;
      calculatedCenter = [avgLat, avgLng];
      calculatedZoom = facilityCoords.length <= 1 ? 13 : facilityCoords.length < 15 ? 10 : 9;
    }

    return { center: calculatedCenter, zoom: calculatedZoom };
  }, [user, isOnline, scopedFacilities, tenantCenter, tenantZoom]);

  return (
    <div className="h-full">
      <MapView
        facilities={scopedFacilities}
        villages={scopedVillages}
        center={center}
        zoom={zoom}
        height="100%"
        showFacilityList={true}
      />
    </div>
  );
}

