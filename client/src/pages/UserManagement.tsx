import { useState, useMemo } from "react";
import { GeoCascadeFilter } from "@/components/GeoCascadeFilter";
import { buildGeoMaps, getRecordHierarchy } from "@/lib/geoHierarchy";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/components/DataTable";
import {
  Users,
  Shield,
  MapPin,
  Search,
  Edit3,
  Check,
  X,
  Lock,
  Unlock,
  AlertTriangle,
  Building,
  Map,
  Compass,
  Plus,
  Trash2,
  Download,
  Upload,
  Activity,
  Clock,
  Loader2,
  KeyRound,
  History,
  RefreshCw,
  Globe2,
  Monitor,
  FilePenLine,
} from "lucide-react";
import { EntityHistoryDrawer } from "@/components/history/EntityHistoryDrawer";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { User, Province, District, Facility } from "@shared/schema";
import { ROLE_PERMISSIONS, type Permission } from "@shared/permissions";
import { canAccessPermissionManagement, canAccessRoleManagement, hasAnyPermission } from "@/lib/accessControl";

function csvEscape(v: any): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// ---------------------------------------------------------------------------
// CSV bulk import helpers
// ---------------------------------------------------------------------------
// parseCsv: RFC-4180-ish parser that handles quoted fields, escaped quotes,
// and embedded newlines/commas. We avoid bringing in a CSV library because
// the user list import is the only place that needs it.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  // Strip BOM if present.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ",") { row.push(field); field = ""; i++; continue; }
    if (c === "\r") { i++; continue; }
    if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
    field += c; i++;
  }
  // Flush trailing field/row if file didn't end with a newline.
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

type ImportRowStatus = "pending" | "ok" | "error";
type ImportRow = {
  rowIndex: number;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  provinceName: string;
  districtName: string;
  facilityName: string;
  // Resolved during validation.
  provinceId: number | null;
  districtId: number | null;
  facilityId: number | null;
  // Workflow state.
  status: ImportRowStatus;
  message: string;
};

const KNOWN_ROLES = new Set([
  "facility_clerk",
  "facility_in_charge",
  "district_manager",
  "provincial_coordinator",
  "national_admin",
  "gis_specialist",
  // Implementing partner roles (facility/district/province/national)
  "facility_partner",
  "district_partner",
  "provincial_partner",
  "national_partner",
  // National programme management
  "national_manager",
]);

// Build an ImportRow list from parsed CSV. The first row is treated as the
// header. We accept several common header spellings so admins can re-upload
// an exported file as-is.
//
// Resolution model (matters when the same name appears in multiple parents):
//   - Province name → unique global lookup; ambiguity flagged.
//   - District name → if a Province column resolved, scope to that province;
//     otherwise unique global lookup; ambiguity flagged.
//   - Facility name → if District resolved, scope to that district; else if
//     Province resolved, scope to that province; else global unique; ambiguity
//     flagged. This prevents silently mapping "Central HC" in two districts
//     to the wrong facility.
function buildImportRows(
  parsed: string[][],
  provinces: any[],
  districts: any[],
  facilities: any[],
  allowedRoles: Set<string>,
): { rows: ImportRow[]; headerError: string | null } {
  if (parsed.length < 2) {
    return { rows: [], headerError: "CSV is empty — needs at least a header row and one data row." };
  }
  const header = parsed[0].map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => {
    for (const n of names) {
      const idx = header.indexOf(n.toLowerCase());
      if (idx >= 0) return idx;
    }
    return -1;
  };
  const cEmail = col(["email", "email address"]);
  const cFirst = col(["first name", "firstname", "first"]);
  const cLast = col(["last name", "lastname", "last", "surname"]);
  const cRole = col(["role", "roles"]);
  const cProv = col(["province"]);
  const cDist = col(["district"]);
  const cFac = col(["facility", "facility name"]);
  if (cEmail < 0) {
    return { rows: [], headerError: "Missing required column: Email. Use the Export CSV file as a template." };
  }

  const normName = (s: string) => s.trim().toLowerCase();

  // Build resolver helpers. Each returns either a single id, null (not found),
  // or the literal "ambiguous" so callers can produce a precise error.
  // Note: lucide's `Map` icon is imported in this file, so we deliberately
  // avoid `new Map()` and use plain Records keyed by name (or "parentId::name").
  type Resolved = number | null | "ambiguous";

  const provBuckets: Record<string, number[]> = {};
  (provinces || []).forEach((p: any) => {
    const k = normName(p.name || "");
    if (!k) return;
    (provBuckets[k] ||= []).push(p.id);
  });
  const resolveProvince = (name: string): Resolved => {
    const ids = provBuckets[normName(name)];
    if (!ids || ids.length === 0) return null;
    if (ids.length > 1) return "ambiguous";
    return ids[0];
  };

  // Districts indexed both by global name and by (provinceId, name).
  const distGlobal: Record<string, number[]> = {};
  const distByProv: Record<string, number> = {};
  (districts || []).forEach((d: any) => {
    const k = normName(d.name || "");
    if (!k) return;
    (distGlobal[k] ||= []).push(d.id);
    if (d.provinceId != null) distByProv[`${d.provinceId}::${k}`] = d.id;
  });
  const resolveDistrict = (name: string, provinceId: number | null): Resolved => {
    const k = normName(name);
    if (provinceId != null) {
      const scoped = distByProv[`${provinceId}::${k}`];
      return scoped ?? null;
    }
    const ids = distGlobal[k];
    if (!ids || ids.length === 0) return null;
    if (ids.length > 1) return "ambiguous";
    return ids[0];
  };

  // Facilities indexed by global, by (districtId,name), and by (provinceId,name).
  const facGlobal: Record<string, number[]> = {};
  const facByDist: Record<string, number[]> = {};
  const facByProv: Record<string, number[]> = {};
  (facilities || []).forEach((f: any) => {
    const k = normName(f.name || "");
    if (!k) return;
    (facGlobal[k] ||= []).push(f.id);
    if (f.districtId != null) (facByDist[`${f.districtId}::${k}`] ||= []).push(f.id);
    const fProvId = f.provinceId ?? districts.find((d: any) => Number(d.id) === Number(f.districtId))?.provinceId; if (fProvId != null) (facByProv[`${f.provinceId}::${k}`] ||= []).push(f.id);
  });
  const resolveFacility = (
    name: string,
    districtId: number | null,
    provinceId: number | null,
  ): Resolved => {
    const k = normName(name);
    if (districtId != null) {
      const ids = facByDist[`${districtId}::${k}`];
      if (!ids || ids.length === 0) return null;
      if (ids.length > 1) return "ambiguous";
      return ids[0];
    }
    if (provinceId != null) {
      const ids = facByProv[`${provinceId}::${k}`];
      if (!ids || ids.length === 0) return null;
      if (ids.length > 1) return "ambiguous";
      return ids[0];
    }
    const ids = facGlobal[k];
    if (!ids || ids.length === 0) return null;
    if (ids.length > 1) return "ambiguous";
    return ids[0];
  };

  const rows: ImportRow[] = [];
  for (let i = 1; i < parsed.length; i++) {
    const r = parsed[i];
    const email = (r[cEmail] ?? "").trim();
    if (!email) continue; // skip blank lines silently
    const firstName = cFirst >= 0 ? (r[cFirst] ?? "").trim() : "";
    const lastName = cLast >= 0 ? (r[cLast] ?? "").trim() : "";
    const roleRaw = cRole >= 0 ? (r[cRole] ?? "").trim() : "facility_clerk";
    // Roles column may be pipe-separated ("facility_clerk|gis_specialist") —
    // we take the first role for now; multi-role import is a follow-up.
    const role = (roleRaw.split("|")[0] || "facility_clerk").trim();
    const provinceName = cProv >= 0 ? (r[cProv] ?? "").trim() : "";
    const districtName = cDist >= 0 ? (r[cDist] ?? "").trim() : "";
    const facilityName = cFac >= 0 ? (r[cFac] ?? "").trim() : "";

    let status: ImportRowStatus = "pending";
    const issues: string[] = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issues.push("invalid email");
    if (role && !allowedRoles.has(role)) issues.push(`unknown role "${role}"`);

    // Resolve hierarchically; surface "not found" / "ambiguous" distinctly.
    let provinceId: number | null = null;
    if (provinceName) {
      const res = resolveProvince(provinceName);
      if (res === "ambiguous") issues.push(`province "${provinceName}" matches multiple records`);
      else if (res == null) issues.push(`province "${provinceName}" not found`);
      else provinceId = res;
    }
    let districtId: number | null = null;
    if (districtName) {
      const res = resolveDistrict(districtName, provinceId);
      if (res === "ambiguous") issues.push(`district "${districtName}" matches multiple records — add a Province column to disambiguate`);
      else if (res == null) issues.push(`district "${districtName}" not found${provinceId != null ? " in given province" : ""}`);
      else districtId = res;
    }
    let facilityId: number | null = null;
    if (facilityName) {
      const res = resolveFacility(facilityName, districtId, provinceId);
      if (res === "ambiguous") issues.push(`facility "${facilityName}" matches multiple records — add District (and Province) to disambiguate`);
      else if (res == null) issues.push(`facility "${facilityName}" not found${districtId != null ? " in given district" : ""}`);
      else facilityId = res;
    }

    if (issues.length > 0) status = "error";
    rows.push({
      rowIndex: i + 1,
      email,
      firstName,
      lastName,
      role,
      provinceName,
      districtName,
      facilityName,
      provinceId,
      districtId,
      facilityId,
      status,
      message: issues.join("; "),
    });
  }
  return { rows, headerError: null };
}

function downloadImportTemplate() {
  const header = ["Email", "First Name", "Last Name", "Role", "Province", "District", "Facility"];
  const sample = ["jane.doe@example.com", "Jane", "Doe", "facility_clerk", "", "", ""];
  const csv = [header, sample].map((r) => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "vaxplan-users-template.csv";
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function exportUsersCsv(users: any[], provinces: any[], districts: any[], facilities: any[]) {
  const pById: Record<number, string> = {};
  (provinces || []).forEach((p: any) => { pById[p.id] = p.name; });
  const dById: Record<number, string> = {};
  (districts || []).forEach((d: any) => { dById[d.id] = d.name; });
  const fById: Record<number, string> = {};
  (facilities || []).forEach((f: any) => { fById[f.id] = f.name; });
  const header = ["Email", "First Name", "Last Name", "Role", "Active", "Province", "District", "Facility", "Last Login", "Created"];
  const rows = users.map((u) => [
    u.email, u.firstName, u.lastName,
    u.role || (Array.isArray(u.roles) ? u.roles.join("|") : ""),
    u.isActive ? "yes" : "no",
    pById[u.provinceId] || "",
    dById[u.districtId] || "",
    fById[u.facilityId] || "",
    u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : "",
    u.createdAt ? new Date(u.createdAt).toISOString() : "",
  ]);
  const csv = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `vaxplan-users-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

type ThresholdValue = { warn: number; max: number } | null;
type ThresholdDiffRow = {
  antigen: string;
  old: ThresholdValue;
  new: ThresholdValue;
  defaults: ThresholdValue;
};

function fmtThreshold(v: ThresholdValue, fallback: ThresholdValue): string {
  if (v) return `warn ${v.warn}% / max ${v.max}%`;
  if (fallback) return `default (warn ${fallback.warn}% / max ${fallback.max}%)`;
  return "default";
}

function WastageThresholdDiff({ entry }: { entry: any }) {
  const nv = entry?.newValue ?? {};
  const ov = entry?.oldValue ?? {};
  let diff: ThresholdDiffRow[] = Array.isArray(nv?.diff) ? (nv.diff as ThresholdDiffRow[]) : [];

  // Backfill a diff for legacy entries that only stored overrideCount.
  if (diff.length === 0 && (nv?.overrides || ov?.overrides)) {
    const prev = (ov?.overrides ?? {}) as Record<string, { warn: number; max: number }>;
    const next = (nv?.overrides ?? {}) as Record<string, { warn: number; max: number }>;
    const seen: Record<string, true> = {};
    Object.keys(prev).forEach((k) => { seen[k] = true; });
    Object.keys(next).forEach((k) => { seen[k] = true; });
    const keys: string[] = Object.keys(seen).sort();
    diff = keys
      .filter((k) => {
        const a = prev[k]; const b = next[k];
        return !(a && b && a.warn === b.warn && a.max === b.max);
      })
      .map((k) => ({ antigen: k, old: prev[k] ?? null, new: next[k] ?? null, defaults: null }));
  }

  if (diff.length === 0) {
    const count = typeof nv?.overrideCount === "number" ? nv.overrideCount : null;
    return (
      <div className="text-xs text-muted-foreground bg-muted/40 rounded-xl px-3 py-2">
        Wastage thresholds saved{count != null ? ` (${count} custom)` : ""}. No per-antigen diff recorded for this entry.
      </div>
    );
  }

  return (
    <div className="bg-muted/40 rounded-xl px-3 py-2 space-y-1" data-testid={`wastage-diff-${entry.id}`}>
      <div className="text-xs font-medium text-foreground">Customized wastage thresholds</div>
      <ul className="text-xs text-muted-foreground space-y-0.5">
        {diff.map((row) => {
          let label = "changed";
          if (!row.old && row.new) label = "added override";
          else if (row.old && !row.new) label = "reverted to default";
          return (
            <li key={row.antigen} className="flex flex-wrap items-center gap-x-2">
              <span className="font-mono text-foreground">{row.antigen}</span>
              <Badge variant="outline" className="text-[10px] capitalize">{label}</Badge>
              <span>{fmtThreshold(row.old, row.defaults)}</span>
              <span aria-hidden>→</span>
              <span className="text-foreground">{fmtThreshold(row.new, row.defaults)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ActivityLogPanel({ users }: { users: any[] }) {
  const [userFilter, setUserFilter] = useState<string>("all");
  const [entityFilter, setEntityFilter] = useState<string>("all");

  const { data: logs = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/audit-logs", { userId: userFilter, entityType: entityFilter }],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "200" });
      if (userFilter !== "all") params.set("userId", userFilter);
      if (entityFilter !== "all") params.set("entityType", entityFilter);
      const r = await fetch(`/api/audit-logs?${params.toString()}`, { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load audit logs");
      return r.json();
    },
  });

  const userById = useMemo(() => {
    const m: Record<string, any> = {};
    users.forEach((u) => { if (u?.id) m[u.id] = u; });
    return m;
  }, [users]);

  const entityTypes = useMemo<string[]>(() => {
    const seen: Record<string, true> = {};
    logs.forEach((l: any) => { if (l.entityType) seen[l.entityType] = true; });
    return Object.keys(seen).sort();
  }, [logs]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-3 md:items-center">
        <div className="flex-1">
          <h3 className="text-lg font-bold text-foreground">User & system activity</h3>
          <p className="text-muted-foreground text-xs">Read-only audit trail of every create / update / delete on records across this tenant.</p>
        </div>
        <select
          className="bg-background border border-border rounded-xl px-3 py-2 text-sm"
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          data-testid="filter-user"
        >
          <option value="all">All users</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.firstName || ""} {u.lastName || ""} ({u.email})</option>)}
        </select>
        <select
          className="bg-background border border-border rounded-xl px-3 py-2 text-sm"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          data-testid="filter-entity"
        >
          <option value="all">All entities</option>
          {entityTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      {isLoading ? (
        <div className="text-center p-12 text-muted-foreground text-sm">Loading audit logs…</div>
      ) : logs.length === 0 ? (
        <div className="text-center p-12 bg-card rounded-3xl border border-border">
          <Clock className="h-10 w-10 text-muted-foreground/50 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No activity recorded yet for the selected filters.</p>
        </div>
      ) : (
        <div className="bg-card rounded-3xl border border-border divide-y">
          {logs.map((l: any) => {
            const actor = l.userId ? userById[l.userId] : null;
            const actorLabel = actor ? `${actor.firstName || ""} ${actor.lastName || ""} (${actor.email})`.trim() : (l.userId || "system");
            return (
              <div key={l.id} className="px-4 py-3 flex flex-col gap-2" data-testid={`audit-${l.id}`}>
                <div className="flex flex-col md:flex-row md:items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="capitalize text-xs">{l.action}</Badge>
                      <span className="text-sm font-medium">{l.entityType}{l.entityId ? ` #${l.entityId}` : ""}</span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">by {actorLabel}</div>
                  </div>
                  <div className="text-xs text-muted-foreground">{l.createdAt ? new Date(l.createdAt).toLocaleString() : ""}</div>
                </div>
                {l.action === "update_wastage_thresholds" && (
                  <WastageThresholdDiff entry={l} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type UserActivityEvent = {
  id: string;
  source: "audit" | "navigation";
  action: string;
  title: string;
  entityType?: string | null;
  entityId?: number | null;
  path?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  location?: string | null;
  userAgent?: string | null;
  occurredAt?: string | null;
  lastSeenAt?: string | null;
};

function describeDevice(userAgent?: string | null) {
  if (!userAgent) return "Device not recorded";
  const browser = /Edg\//.test(userAgent) ? "Edge" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "Browser";
  const os = /Windows/.test(userAgent) ? "Windows" : /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Mac OS/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : "Unknown OS";
  return `${browser} on ${os}`;
}

function UserActivityProfile({ user }: { user: User }) {
  const [source, setSource] = useState<"all" | "audit" | "navigation">("all");
  const [query, setQuery] = useState("");
  const { data, isLoading, isFetching, refetch, dataUpdatedAt } = useQuery<any>({
    queryKey: ["/api/users", user.id, "activity"],
    queryFn: async () => {
      const response = await fetch(`/api/users/${encodeURIComponent(user.id)}/activity?limit=500`, { credentials: "include" });
      if (!response.ok) throw new Error("Failed to load user activity");
      return response.json();
    },
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
  const events: UserActivityEvent[] = data?.events || [];
  const summary = data?.summary || {};
  const filtered = events.filter((event) => {
    if (source !== "all" && event.source !== source) return false;
    const haystack = [event.action, event.title, event.entityType, event.entityId, event.path, event.location, event.ipAddress]
      .filter(Boolean).join(" ").toLowerCase();
    return !query.trim() || haystack.includes(query.trim().toLowerCase());
  });

  return (
    <div className="space-y-5" data-testid={`user-activity-${user.id}`}>
      <div className="rounded-2xl border border-indigo-500/20 bg-gradient-to-br from-indigo-500/10 via-background to-cyan-500/5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-indigo-500" />
              <h4 className="font-bold text-base">Enterprise Activity Intelligence</h4>
              <Badge className={summary.isOnline ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/20" : "bg-muted text-muted-foreground"}>
                {summary.isOnline ? "● Online now" : "Offline"}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Tenant-scoped, read-only event history. Refreshes automatically every 15 seconds.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="gap-2 rounded-xl">
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh now
          </Button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-5">
          {[
            ["Visible events", summary.totalEvents ?? 0],
            ["Last 24 hours", summary.last24Hours ?? 0],
            ["Last 7 days", summary.last7Days ?? 0],
            ["Unique pages", summary.uniquePages ?? 0],
            ["Last seen", summary.lastSeenAt ? new Date(summary.lastSeenAt).toLocaleString() : "Never"],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-xl border bg-background/75 p-3">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{label}</div>
              <div className="mt-1 text-sm font-bold break-words">{value}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search action, page, record, location or IP…" className="pl-9 rounded-xl" />
        </div>
        <select value={source} onChange={(event) => setSource(event.target.value as typeof source)} className="rounded-xl border bg-background px-3 py-2 text-sm">
          <option value="all">All activity</option>
          <option value="audit">Record changes</option>
          <option value="navigation">Page navigation</option>
        </select>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />Loading detailed activity…</div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center rounded-2xl border bg-muted/20 text-sm text-muted-foreground">No activity matches these filters.</div>
      ) : (
        <div className="rounded-2xl border overflow-hidden divide-y max-h-[52vh] overflow-y-auto">
          {filtered.map((event) => (
            <div key={event.id} className="p-4 bg-card hover:bg-muted/20 transition-colors">
              <div className="flex items-start gap-3">
                <div className={`rounded-xl p-2 ${event.source === "navigation" ? "bg-cyan-500/10 text-cyan-600" : "bg-indigo-500/10 text-indigo-600"}`}>
                  {event.source === "navigation" ? <Globe2 className="h-4 w-4" /> : <FilePenLine className="h-4 w-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm capitalize">{event.title || event.action.replace(/_/g, " ")}</span>
                    <Badge variant="outline" className="text-[10px]">{event.source === "navigation" ? "Navigation" : "Audit event"}</Badge>
                    {event.entityType && <Badge variant="secondary" className="text-[10px]">{event.entityType}{event.entityId ? ` #${event.entityId}` : ""}</Badge>}
                  </div>
                  {event.path && <div className="mt-1 text-xs font-mono text-cyan-700 dark:text-cyan-300 break-all">{event.path}</div>}
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{event.occurredAt ? new Date(event.occurredAt).toLocaleString() : "Unknown time"}</span>
                    <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{event.location || event.ipAddress || "Location not recorded"}</span>
                    <span className="flex items-center gap-1"><Monitor className="h-3 w-3" />{describeDevice(event.userAgent)}</span>
                    {event.ipAddress && <span className="font-mono">IP: {event.ipAddress}</span>}
                  </div>
                  {(event.oldValue != null || event.newValue != null) && (
                    <details className="mt-3 rounded-xl border bg-muted/20 px-3 py-2 text-xs">
                      <summary className="cursor-pointer font-semibold text-foreground">Inspect before / after record details</summary>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 mt-2">
                        <pre className="overflow-auto rounded-lg bg-background p-2 text-[10px] whitespace-pre-wrap break-all"><strong>Before</strong>{"\n"}{JSON.stringify(event.oldValue, null, 2) || "—"}</pre>
                        <pre className="overflow-auto rounded-lg bg-background p-2 text-[10px] whitespace-pre-wrap break-all"><strong>After</strong>{"\n"}{JSON.stringify(event.newValue, null, 2) || "—"}</pre>
                      </div>
                    </details>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="text-[10px] text-muted-foreground text-right">Last refreshed {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString() : "—"}</div>
    </div>
  );
}

const ALL_ROLES = [
  // Core health facility roles
  { value: "facility_clerk", label: "Facility Clerk" },
  { value: "facility_in_charge", label: "Facility In-Charge" },
  // Geographic management roles
  { value: "district_manager", label: "District Manager" },
  { value: "provincial_coordinator", label: "Provincial Coordinator" },
  // Specialist & admin roles
  { value: "gis_specialist", label: "GIS Specialist" },
  { value: "national_admin", label: "National Admin" },
  // Implementing partner roles (read-only / collaborative by default)
  { value: "facility_partner", label: "Implementing Partner (Facility)" },
  { value: "district_partner", label: "Implementing Partner (District)" },
  { value: "provincial_partner", label: "Implementing Partner (Province)" },
  { value: "national_partner", label: "Implementing Partner (National)" },
  // National programme management / coordination
  { value: "national_manager", label: "National Coordinator (Program Data & Features)" },
];

const ALL_PERMISSIONS: { value: Permission; label: string; desc: string }[] = [
  { value: "view_clients", label: "View Clients", desc: "Allows reading child and maternal demographic records" },
  { value: "create_client", label: "Create Client", desc: "Allows registering new child and maternal profiles" },
  { value: "edit_client", label: "Edit Client", desc: "Allows updating demographic details" },
  { value: "log_immunization", label: "Log Immunizations", desc: "Allows recording administered vaccine logs" },
  { value: "send_reminders", label: "Send Reminders", desc: "Allows dispatching reminder notices and SMS messages" },
  { value: "view_session_plans", label: "View Sessions", desc: "Allows browsing upcoming vaccination sessions" },
  { value: "manage_session_plans", label: "Manage Sessions", desc: "Allows scheduling, modifying and deleting session targets" },
  { value: "approve_plans", label: "Approve Schedule Plans", desc: "Allows moving session drafts to finalized status" },
  { value: "view_stock", label: "View Stock Ledger", desc: "Allows viewing dynamic vaccine vial stock availability" },
  { value: "manage_stock", label: "Manage Stock Transactions", desc: "Allows logging vaccine stock adjustments and deliveries" },
  { value: "view_mobilization", label: "View Mobilizations", desc: "Allows viewing community campaigns" },
  { value: "manage_mobilization", label: "Manage Mobilizations", desc: "Allows authoring mobilization events" },
  { value: "view_budget", label: "View Budgets", desc: "Allows viewing session cost projections" },
  { value: "manage_budget", label: "Manage Budgets", desc: "Allows entering budget items" },
  { value: "approve_budget", label: "Approve Budgets", desc: "Allows final signoff on cost items" },
  { value: "view_reports", label: "View Reports", desc: "Allows reading monthly statistical aggregations" },
  { value: "manage_reports", label: "Manage Reports", desc: "Allows generating custom HIS exports" },
  { value: "manage_boundaries", label: "Manage Boundaries", desc: "Allows uploading GADM boundaries and catchments" },
  { value: "manage_users", label: "Manage User Access", desc: "Allows editing user roles and data scopes" }
];

export default function UserManagement() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  // Who may see the admin password create/reset controls. The SERVER is the
  // real security boundary: `/api/auth/set-password` only authorizes platform
  // admins (any tenant) and national administrators / programme coordinators
  // in their own
  // home tenant, and rejects cross-tenant writes with a 403 that the reset
  // mutation surfaces as a toast.
  //
  // We deliberately gate the UI on ROLE ONLY and do NOT try to detect
  // "home vs viewed tenant" on the client. A user's home tenant can be
  // resolved server-side from SSO domain mapping or an approved signup invite
  // — not just `users.tenantId` — so `currentUser.tenantId` is frequently null
  // for legitimate home-tenant admins. Comparing it against the viewed tenant
  // therefore produced false negatives that hid the control on the user's own
  // tenant. Showing it for the right roles and letting the server 403 handle
  // the rare cross-tenant case is correct and robust.
  const isPlatformAdmin = !!(currentUser as any)?.isPlatformAdmin;
  // Recognize the password-management roles from EITHER the legacy `role`
  // string or the `roles[]` array, mirroring the server's set-password gate so
  // the UI control isn't hidden from an admin whose status lives only in the
  // array.
  const currentUserRoles: string[] = Array.isArray((currentUser as any)?.roles)
    ? ((currentUser as any).roles as string[])
    : [];
  const hasPasswordRole =
    currentUser?.role === "national_admin" ||
    (currentUser?.role as string) === "national_program_manager" ||
    (currentUser?.role as string) === "national_manager" ||
    currentUserRoles.includes("national_admin") ||
    currentUserRoles.includes("national_program_manager") ||
    currentUserRoles.includes("national_manager");
  const canManagePasswords = isPlatformAdmin || hasPasswordRole;
  const canCreateUsers = hasAnyPermission(currentUser as any, ["users.create", "manage_users"]);
  const canUpdateUsers = hasAnyPermission(currentUser as any, ["users.update", "users.assign_roles", "users.assign_permissions", "manage_users"]);
  const canDeactivateUsers = hasAnyPermission(currentUser as any, ["users.deactivate", "manage_users"]);
  const canAssignRoles = hasAnyPermission(currentUser as any, ["users.assign_roles", "manage_users"]);
  const canAssignPermissions = hasAnyPermission(currentUser as any, ["users.assign_permissions", "permissions.assign", "manage_users"]);
  const canManageRoles = canAccessRoleManagement(currentUser as any);
  const canManagePermissions = canAccessPermissionManagement(currentUser as any);
  const [searchTerm, setSearchTerm] = useState("");
  const [geoFilterProvinceId, setGeoFilterProvinceId] = useState<number | null>(null);
  const [geoFilterDistrictId, setGeoFilterDistrictId] = useState<number | null>(null);
  const [geoFilterFacilityId, setGeoFilterFacilityId] = useState<number | null>(null);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [activityUser, setActivityUser] = useState<User | null>(null);
  const { data: tenantStaff = [] } = useQuery<any[]>({
    queryKey: ["/api/staff"],
    queryFn: async () => {
      const r = await fetch("/api/staff", { credentials: "include" });
      return r.ok ? r.json() : [];
    },
  });
  const staffLinkMutation = useMutation({
    mutationFn: async ({ userId, staffId }: { userId: string; staffId: number | null }) => {
      const r = await fetch(`/api/users/${encodeURIComponent(userId)}/staff-link`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ staffId }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.message || "Failed to update staff link");
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/staff"] });
      toast({ title: "Staff Link Updated", description: "User account staff linkage has been saved." });
    },
    onError: (err: any) => {
      toast({ title: "Staff Link Failed", description: err?.message || "Could not update staff link", variant: "destructive" });
    },
  });
  const [historyUser, setHistoryUser] = useState<User | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  // Modal editing states
  const [assignedRoles, setAssignedRoles] = useState<string[]>([]);
  const [permissionOverrides, setPermissionOverrides] = useState<string[]>([]);

  // Permission CRUD editing states
  const [isAddingPermission, setIsAddingPermission] = useState(false);
  const [newPermCode, setNewPermCode] = useState("");
  const [newPermName, setNewPermName] = useState("");
  const [newPermDesc, setNewPermDesc] = useState("");

  const [isEditingPermission, setIsEditingPermission] = useState(false);
  const [editPermId, setEditPermId] = useState<number | null>(null);
  const [editPermCode, setEditPermCode] = useState("");
  const [editPermName, setEditPermName] = useState("");
  const [editPermDesc, setEditPermDesc] = useState("");
  const [scopeProvinces, setScopeProvinces] = useState<number[]>([]);
  const [scopeDistricts, setScopeDistricts] = useState<number[]>([]);
  const [scopeFacilities, setScopeFacilities] = useState<number[]>([]);
  const [districtSearch, setDistrictSearch] = useState("");
  const [facilitySearch, setFacilitySearch] = useState("");

  // General details editing states
  const [userEmail, setUserEmail] = useState("");
  const [userFirstName, setUserFirstName] = useState("");
  const [userLastName, setUserLastName] = useState("");
  const [userIsActive, setUserIsActive] = useState(true);
  const [userFacilityId, setUserFacilityId] = useState<number | null>(null);
  const [userDistrictId, setUserDistrictId] = useState<number | null>(null);
  const [userProvinceId, setUserProvinceId] = useState<number | null>(null);

  // Add User Modal states
  const [isAdding, setIsAdding] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addFirstName, setAddFirstName] = useState("");
  const [addLastName, setAddLastName] = useState("");
  const [addRoles, setAddRoles] = useState<string[]>(["facility_clerk"]);
  const [addIsActive, setAddIsActive] = useState(true);
  const [addProvinceId, setAddProvinceId] = useState<number | null>(null);
  const [addDistrictId, setAddDistrictId] = useState<number | null>(null);
  const [addFacilityId, setAddFacilityId] = useState<number | null>(null);
  const [addPassword, setAddPassword] = useState("");

  // Admin password reset (inside the edit dialog).
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // ---- CSV bulk import state ---------------------------------------------
  // Open the import dialog with `isImporting`. The dialog has two phases:
  //   1) file picker → parse CSV → show preview table
  //   2) commit → POST one user at a time, updating row.status as we go
  const [isImporting, setIsImporting] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importHeaderError, setImportHeaderError] = useState<string | null>(null);
  const [importFileName, setImportFileName] = useState<string>("");
  const [importInFlight, setImportInFlight] = useState(false);

  // Custom Roles CRUD Dialog States
  const [isAddingRole, setIsAddingRole] = useState(false);
  const [newRoleCode, setNewRoleCode] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRolePermissions, setNewRolePermissions] = useState<string[]>([]);

  const [selectedRole, setSelectedRole] = useState<any | null>(null);
  const [isEditingRole, setIsEditingRole] = useState(false);
  const [editRoleName, setEditRoleName] = useState("");
  const [editRolePermissions, setEditRolePermissions] = useState<string[]>([]);

  // Queries
  const { data: usersList, isLoading: loadingUsers } = useQuery<User[]>({
    queryKey: ["/api/users"],
  });

  const { data: dbRoles, isLoading: loadingRoles } = useQuery<any[]>({
    queryKey: ["/api/user-roles"],
  });

  // Custom Roles Mutations
  const createRoleMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/user-roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to create custom role");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Role created successfully", description: "The custom user role has been registered." });
      queryClient.invalidateQueries({ queryKey: ["/api/user-roles"] });
      setIsAddingRole(false);
      setNewRoleCode("");
      setNewRoleName("");
      setNewRolePermissions([]);
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Failed to create role", description: err.message });
    }
  });

  const updateRoleMutation = useMutation({
    mutationFn: async ({ id, name, permissions }: { id: number; name: string; permissions: string[] }) => {
      const res = await fetch(`/api/user-roles/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, permissions }),
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to update custom role");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Role updated successfully", description: "The custom user role permissions have been saved." });
      queryClient.invalidateQueries({ queryKey: ["/api/user-roles"] });
      setIsEditingRole(false);
      setSelectedRole(null);
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Failed to update role", description: err.message });
    }
  });

  const deleteRoleMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/user-roles/${id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to delete custom role");
      }
      return true;
    },
    onSuccess: () => {
      toast({ title: "Role deleted", description: "The custom user role was permanently removed." });
      queryClient.invalidateQueries({ queryKey: ["/api/user-roles"] });
      setIsEditingRole(false);
      setSelectedRole(null);
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Failed to delete role", description: err.message });
    }
  });

  const { data: dbPermissions = [], isLoading: loadingPermissions } = useQuery<any[]>({
    queryKey: ["/api/user-permissions"],
  });

  const permissionsList = useMemo(() => {
    if (!dbPermissions || dbPermissions.length === 0) {
      return ALL_PERMISSIONS.map(p => ({ id: undefined as number | undefined, value: p.value, label: p.label, desc: p.desc }));
    }
    return dbPermissions.map((p: any) => ({
      id: p.id as number,
      value: p.code as Permission,
      label: p.name,
      desc: p.description || "",
    }));
  }, [dbPermissions]);

  const createPermissionMutation = useMutation({
    mutationFn: async (data: { code: string; name: string; description: string }) => {
      const res = await fetch("/api/user-permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to create custom permission");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Permission created successfully", description: "The custom user permission has been registered." });
      queryClient.invalidateQueries({ queryKey: ["/api/user-permissions"] });
      setIsAddingPermission(false);
      setNewPermCode("");
      setNewPermName("");
      setNewPermDesc("");
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Failed to create permission", description: err.message });
    }
  });

  const updatePermissionMutation = useMutation({
    mutationFn: async ({ id, name, description }: { id: number; name: string; description: string }) => {
      const res = await fetch(`/api/user-permissions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description }),
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to update custom permission");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Permission updated successfully", description: "The custom user permission details have been saved." });
      queryClient.invalidateQueries({ queryKey: ["/api/user-permissions"] });
      setIsEditingPermission(false);
      setEditPermId(null);
      setEditPermCode("");
      setEditPermName("");
      setEditPermDesc("");
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Failed to update permission", description: err.message });
    }
  });

  const deletePermissionMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/user-permissions/${id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to delete custom permission");
      }
      return true;
    },
    onSuccess: () => {
      toast({ title: "Permission deleted", description: "The custom user permission was permanently removed." });
      queryClient.invalidateQueries({ queryKey: ["/api/user-permissions"] });
      setIsEditingPermission(false);
      setEditPermId(null);
    },
    onError: (err: any) => {
      toast({ variant: "destructive", title: "Failed to delete permission", description: err.message });
    }
  });

  const { data: provinces } = useQuery<Province[]>({
    queryKey: ["/api/provinces"],
  });

  const { data: districts } = useQuery<District[]>({
    queryKey: ["/api/districts"],
  });

  const { data: facilities } = useQuery<Facility[]>({
    queryKey: ["/api/facilities"],
  });

  // Mutations
  // ---- CSV bulk import handlers ------------------------------------------
  // onImportFileChosen: reads the selected file, parses it, runs validation
  // against the loaded province/district/facility lists, and populates the
  // preview table. Validation errors are surfaced per-row; the admin can
  // still commit, but error rows are skipped.
  async function onImportFileChosen(file: File) {
    setImportFileName(file.name);
    setImportHeaderError(null);
    setImportRows([]);
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      // Allowed roles = built-ins (KNOWN_ROLES) ∪ any tenant-defined custom
      // roles loaded from /api/user-roles. Without this merge, importing a
      // legitimate custom role code would be flagged as "unknown role".
      const allowedRoles = new Set<string>(KNOWN_ROLES);
      for (const r of ((dbRoles || []) as any[])) {
        if (r?.code) allowedRoles.add(String(r.code));
      }
      const { rows, headerError } = buildImportRows(
        parsed,
        (provinces || []) as any[],
        (districts || []) as any[],
        (facilities || []) as any[],
        allowedRoles,
      );
      if (headerError) {
        setImportHeaderError(headerError);
        return;
      }
      // Pre-flight: flag rows whose email is already on file. The server
      // would reject them anyway, but catching it now keeps the preview
      // honest and avoids a spurious red row at commit time.
      const existingEmails = new Set(
        ((usersList || []) as any[])
          .map((u) => (u.email || "").toLowerCase())
          .filter(Boolean),
      );
      for (const r of rows) {
        if (r.status === "pending" && existingEmails.has(r.email.toLowerCase())) {
          r.status = "error";
          r.message = "email already exists";
        }
      }
      setImportRows(rows);
    } catch (err: any) {
      setImportHeaderError(`Could not read file: ${err?.message || String(err)}`);
    }
  }

  // commitImport: POST each pending row sequentially to /api/users. We do
  // them one at a time (not Promise.all) so the audit log stays ordered and
  // so a flaky network doesn't fire off N parallel duplicates.
  async function commitImport() {
    if (importInFlight) return;
    setImportInFlight(true);
    const next = [...importRows];
    let okCount = 0;
    let errCount = 0;
    for (let i = 0; i < next.length; i++) {
      const r = next[i];
      if (r.status !== "pending") continue;
      try {
        const res = await fetch("/api/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: r.email,
            firstName: r.firstName || null,
            lastName: r.lastName || null,
            roles: [r.role || "facility_clerk"],
            isActive: true,
            provinceId: r.provinceId,
            districtId: r.districtId,
            facilityId: r.facilityId,
            dataAccessScope: {
              provinces: r.provinceId ? [r.provinceId] : [],
              districts: r.districtId ? [r.districtId] : [],
              facilities: r.facilityId ? [r.facilityId] : [],
            },
          }),
        });
        if (!res.ok) {
          const msg = (await res.text()) || `HTTP ${res.status}`;
          next[i] = { ...r, status: "error", message: msg };
          errCount++;
        } else {
          next[i] = { ...r, status: "ok", message: "created" };
          okCount++;
        }
        // Update the preview after each row so the admin sees progress.
        setImportRows([...next]);
      } catch (err: any) {
        next[i] = { ...r, status: "error", message: err?.message || String(err) };
        errCount++;
        setImportRows([...next]);
      }
    }
    setImportInFlight(false);
    queryClient.invalidateQueries({ queryKey: ["/api/users"] });
    toast({
      title: "Import complete",
      description: `${okCount} created, ${errCount} skipped/failed`,
      variant: errCount > 0 ? "destructive" : "default",
    });
  }

  const createUserMutation = useMutation({
    mutationFn: async (data: any) => {
      const { password, ...userData } = data;
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(userData),
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to create user account");
      }
      const created = await res.json();
      // If the admin supplied an initial password, set it now so the new user
      // can sign in with email + password right away. Use a direct fetch (never
      // apiRequest) so the plaintext password is never queued to the offline
      // outbox and we only report success on a confirmed server response.
      if (password && created?.email) {
        if (!navigator.onLine) {
          throw new Error("You must be online to set a password.");
        }
        const pres = await fetch("/api/auth/set-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email: created.email, password }),
        });
        if (!pres.ok) {
          let msg = "User created, but setting the password failed.";
          try {
            const body = await pres.json();
            if (body?.message) msg = body.message;
          } catch {
            /* non-JSON error */
          }
          throw new Error(msg);
        }
      }
      return created;
    },
    onSuccess: (data) => {
      toast({
        title: "User created successfully",
        description: addPassword
          ? `Account and password set for ${data.firstName || data.email}`
          : `Registered new user account for ${data.firstName || data.email}`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setIsAdding(false);
      setAddEmail("");
      setAddFirstName("");
      setAddLastName("");
      setAddRoles(["facility_clerk"]);
      setAddIsActive(true);
      setAddProvinceId(null);
      setAddDistrictId(null);
      setAddFacilityId(null);
      setAddPassword("");
      // Clear any active search / geo filters so the newly created user is
      // never hidden behind a filter the admin had set earlier.
      setSearchTerm("");
      setGeoFilterProvinceId(null);
      setGeoFilterDistrictId(null);
      setGeoFilterFacilityId(null);
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "Creation failed",
        description: err.message,
      });
    }
  });

  // Admin reset of another user's password. Uses the same set-password
  // endpoint as creation; the server authorizes only national/platform admins.
  const resetPasswordMutation = useMutation({
    mutationFn: async ({ email, password }: { email: string; password: string }) => {
      // Direct fetch (never apiRequest) so the plaintext password is never
      // queued to the offline outbox and success is only reported on a
      // confirmed server response.
      if (!navigator.onLine) {
        throw new Error("You must be online to reset a password.");
      }
      const res = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        let msg = "Reset failed.";
        try {
          const body = await res.json();
          if (body?.message) msg = body.message;
        } catch {
          /* non-JSON error */
        }
        throw new Error(msg);
      }
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Password reset",
        description: "The new password is active. Share it securely with the user.",
      });
      setResetPasswordValue("");
      setShowAdminPassword(false);
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "Reset failed",
        description: String(err?.message || "").replace(/^\d+:\s*/, "") || "Please try again.",
      });
    },
  });

  // Grant / revoke Super Admin (cross-country access + switching). Visible and
  // usable only by an existing Super Admin; the server enforces the same gate.
  const platformAdminMutation = useMutation({
    mutationFn: async ({ userId, isPlatformAdmin }: { userId: string; isPlatformAdmin: boolean }) => {
      const res = await fetch(`/api/users/${userId}/platform-admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isPlatformAdmin }),
      });
      if (!res.ok) {
        let msg = "Failed to update Super Admin access.";
        try {
          const body = await res.json();
          if (body?.message) msg = body.message;
        } catch {
          /* non-JSON error */
        }
        throw new Error(msg);
      }
      return res.json();
    },
    onSuccess: (updated: any) => {
      toast({
        title: updated?.isPlatformAdmin ? "Super Admin granted" : "Super Admin revoked",
        description: updated?.isPlatformAdmin
          ? "This user can now access and switch between all countries."
          : "This user is now limited to their home country.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setSelectedUser((prev) =>
        prev ? ({ ...prev, isPlatformAdmin: !!updated?.isPlatformAdmin } as User) : prev,
      );
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: String(err?.message || "").replace(/^\d+:\s*/, "") || "Please try again.",
      });
    },
  });

  const updateAccessMutation = useMutation({
    mutationFn: async ({ userId, firstName, lastName, email, isActive, roles, permissions, dataAccessScope, facilityId, districtId, provinceId }: {
      userId: string;
      firstName: string;
      lastName: string;
      email: string;
      isActive: boolean;
      roles: string[];
      permissions: string[];
      dataAccessScope: any;
      facilityId: number | null;
      districtId: number | null;
      provinceId: number | null;
    }) => {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, email, isActive, roles, permissions, dataAccessScope, facilityId, districtId, provinceId }),
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to update user parameters");
      }
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: "User details updated successfully",
        description: `Successfully configured profile and access for ${data.firstName || data.email}`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setIsEditing(false);
      setSelectedUser(null);
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "Update failed",
        description: err.message,
      });
    }
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await fetch(`/api/users/${userId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error(await res.text() || "Failed to delete user account");
      }
      return true;
    },
    onSuccess: () => {
      toast({
        title: "User deleted",
        description: "The user account was permanently deleted.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setIsEditing(false);
      setSelectedUser(null);
    },
    onError: (err: any) => {
      toast({
        variant: "destructive",
        title: "Deletion failed",
        description: err.message,
      });
    }
  });

  const handleOpenEdit = (user: User) => {
    setSelectedUser(user);
    setUserEmail(user.email || "");
    setUserFirstName(user.firstName || "");
    setUserLastName(user.lastName || "");
    setUserIsActive(user.isActive ?? true);
    setUserFacilityId(user.facilityId);
    setUserDistrictId(user.districtId);
    setUserProvinceId(user.provinceId);

    // Parse roles
    const roles: string[] = Array.isArray(user.roles) ? (user.roles as string[]) : [];
    setAssignedRoles(roles.length > 0 ? roles : [user.role]);

    // Parse overrides
    const overrides: string[] = Array.isArray(user.permissions) ? (user.permissions as string[]) : [];
    setPermissionOverrides(overrides);

    // Parse scopes
    const scope = (user.dataAccessScope as any) || { provinces: [], districts: [], facilities: [] };
    setScopeProvinces(Array.isArray(scope.provinces) ? scope.provinces.map(Number) : []);
    setScopeDistricts(Array.isArray(scope.districts) ? scope.districts.map(Number) : []);
    setScopeFacilities(Array.isArray(scope.facilities) ? scope.facilities.map(Number) : []);

    setDistrictSearch("");
    setFacilitySearch("");

    setIsEditing(true);
  };

  const handleSave = () => {
    if (!selectedUser) return;
    updateAccessMutation.mutate({
      userId: selectedUser.id,
      firstName: userFirstName,
      lastName: userLastName,
      email: userEmail,
      isActive: userIsActive,
      roles: assignedRoles,
      permissions: permissionOverrides,
      dataAccessScope: {
        provinces: scopeProvinces,
        districts: scopeDistricts,
        facilities: scopeFacilities
      },
      facilityId: userFacilityId,
      districtId: userDistrictId,
      provinceId: userProvinceId
    });
  };

  const toggleRole = (roleVal: string) => {
    setAssignedRoles(prev =>
      prev.includes(roleVal)
        ? prev.filter(r => r !== roleVal)
        : [...prev, roleVal]
    );
  };

  const togglePermission = (permVal: string) => {
    setPermissionOverrides(prev =>
      prev.includes(permVal)
        ? prev.filter(p => p !== permVal)
        : [...prev, permVal]
    );
  };

  // Scopes toggling helpers
  const toggleProvinceScope = (id: number) => {
    setScopeProvinces(prev => {
      const exists = prev.includes(id);
      if (exists) {
        // Deselect districts under this province
        const disIds = (districts || []).filter(d => Number(d.provinceId) === id).map(d => d.id);
        setScopeDistricts(prevD => prevD.filter(dId => !disIds.includes(dId)));

        // Deselect facilities under those districts
        const facIds = (facilities || []).filter(f => disIds.includes(f.districtId)).map(f => f.id);
        setScopeFacilities(prevF => prevF.filter(fId => !facIds.includes(fId)));

        return prev.filter(x => x !== id);
      } else {
        return [...prev, id];
      }
    });
  };

  const toggleDistrictScope = (id: number) => {
    setScopeDistricts(prev => {
      const exists = prev.includes(id);
      if (exists) {
        // Deselect facilities under this district
        const facIds = (facilities || []).filter(f => f.districtId === id).map(f => f.id);
        setScopeFacilities(prevF => prevF.filter(fId => !facIds.includes(fId)));

        return prev.filter(x => x !== id);
      } else {
        return [...prev, id];
      }
    });
  };

  const toggleFacilityScope = (id: number) => {
    setScopeFacilities(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  // Get aggregated list of permissions given the roles (without overrides)
  const getBasePermissions = (rolesList: string[]) => {
    const list = new Set<Permission>();
    rolesList.forEach(role => {
      const dbRole = dbRoles?.find((r: any) => r.code === role);
      const perms = dbRole ? (dbRole.permissions as Permission[]) : (ROLE_PERMISSIONS[role] || []);
      perms.forEach(p => list.add(p));
    });
    return Array.from(list);
  };

  const activeRolesList = useMemo(() => {
    const roleMap: Record<string, string> = {};
    ALL_ROLES.forEach((r) => {
      roleMap[r.value] = r.label;
    });
    (dbRoles || []).forEach((r: any) => {
      if (r?.code && r?.name) {
        roleMap[r.code] = r.name;
      }
    });

    return Object.entries(roleMap)
      .map(([value, label]) => ({ value, label }))
      .filter((r) => {
        if (currentUser?.role === "district_manager") {
          return ["facility_clerk", "facility_in_charge", "facility_partner", "district_partner"].includes(r.value);
        }
        return true;
      });
  }, [dbRoles, currentUser]);

  const geoMaps = useMemo(
    () => buildGeoMaps({ provinces, districts, villages: [], facilities }),
    [provinces, districts, facilities],
  );

  const filteredUsers = (usersList || []).filter(u => {
    const text = `${u.firstName || ""} ${u.lastName || ""} ${u.email || ""}`.toLowerCase();
    if (!text.includes(searchTerm.toLowerCase())) return false;

    const h = getRecordHierarchy(u as unknown as Record<string, unknown>, geoMaps);
    if (geoFilterProvinceId !== null && h.provinceId !== geoFilterProvinceId) return false;
    if (geoFilterDistrictId !== null && h.districtId !== geoFilterDistrictId) return false;
    if (geoFilterFacilityId !== null && Number((u as any).facilityId) !== geoFilterFacilityId) return false;
    return true;
  });

  const columns = useMemo(() => [
    {
      key: "firstName",
      header: "User Details",
      sortable: true,
      render: (u: User) => (
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-indigo-500/10 flex items-center justify-center font-bold text-sm text-indigo-500 dark:text-indigo-400 uppercase">
            {u.firstName ? u.firstName.charAt(0) : u.email?.charAt(0)}
          </div>
          <div className="min-w-0">
            <h4 className="font-bold text-foreground text-sm truncate">
              {u.firstName || u.lastName ? `${u.firstName || ""} ${u.lastName || ""}` : "Unnamed Staff"}
            </h4>
            <p className="text-xs text-muted-foreground truncate">{u.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: "role",
      header: "Assigned Roles",
      render: (u: User) => {
        const uRoles: string[] = Array.isArray(u.roles) ? (u.roles as string[]) : [];
        const activeRoles = uRoles.length > 0 ? uRoles : [u.role];
        return (
          <div className="flex flex-wrap gap-1">
            {activeRoles.map(role => (
              <Badge key={role} variant="outline" className="bg-indigo-500/5 text-indigo-600 dark:text-indigo-300 border-indigo-500/20 text-[10px] px-2 py-0.5 rounded-md capitalize">
                {role.replace("_", " ")}
              </Badge>
            ))}
          </div>
        );
      },
    },
    {
      key: "location",
      header: "Primary Location",
      render: (u: User) => {
        const userGeo = getRecordHierarchy(u as unknown as Record<string, unknown>, geoMaps);
        const provinceName = userGeo.provinceId !== null
          ? geoMaps.provinceMap.get(userGeo.provinceId)?.name ?? null
          : null;
        const districtName = userGeo.districtId !== null
          ? geoMaps.districtMap.get(userGeo.districtId)?.name ?? null
          : null;
        const facilityName = (u as any).facilityId
          ? geoMaps.facilityMap.get(Number((u as any).facilityId))?.name ?? null
          : null;
        return (
          <div className="text-xs text-foreground/80 space-y-0.5">
            {provinceName && (
              <div className="flex items-center gap-1">
                <Compass className="h-3 w-3 text-emerald-500" />
                <span>{provinceName}</span>
              </div>
            )}
            {districtName && (
              <div className="flex items-center gap-1">
                <Map className="h-3 w-3 text-sky-500" />
                <span>{districtName}</span>
              </div>
            )}
            {facilityName && (
              <div className="flex items-center gap-1">
                <Building className="h-3 w-3 text-amber-500" />
                <span>{facilityName}</span>
              </div>
            )}
            {!provinceName && !districtName && !facilityName && (
              <span className="text-muted-foreground">—</span>
            )}
          </div>
        );
      },
    },
    {
      key: "scopes",
      header: "Data Scope Locks",
      render: (u: User) => {
        const scope = (u.dataAccessScope as any) || { provinces: [], districts: [], facilities: [] };
        const hasRestrictedScope =
          (scope.provinces && scope.provinces.length > 0) ||
          (scope.districts && scope.districts.length > 0) ||
          (scope.facilities && scope.facilities.length > 0);

        if (!hasRestrictedScope) {
          return (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Unlock className="h-3 w-3 text-emerald-500/60" />
              <span>Global Scope</span>
            </div>
          );
        }

        return (
          <div className="text-[10px] space-y-0.5 text-foreground/80">
            {scope.provinces && scope.provinces.length > 0 && (
              <div className="flex items-center gap-1">
                <Compass className="h-2.5 w-2.5 text-emerald-500" />
                <span>Prov IDs: {scope.provinces.join(", ")}</span>
              </div>
            )}
            {scope.districts && scope.districts.length > 0 && (
              <div className="flex items-center gap-1">
                <Map className="h-2.5 w-2.5 text-sky-500" />
                <span>Dist IDs: {scope.districts.join(", ")}</span>
              </div>
            )}
            {scope.facilities && scope.facilities.length > 0 && (
              <div className="flex items-center gap-1">
                <Building className="h-2.5 w-2.5 text-amber-500" />
                <span>Fac IDs: {scope.facilities.join(", ")}</span>
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: "lastLoginAt",
      header: "Last Logged In",
      sortable: true,
      render: (u: User) => (
        <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
          {(u as any).lastLoginAt ? new Date((u as any).lastLoginAt).toLocaleString() : "Never"}
        </span>
      ),
    },
    {
      key: "linkedStaff",
      header: "Linked Staff",
      sortable: false,
      render: (u: User) => {
        const staff = (u as any).linkedStaff;
        if (!staff) {
          return <span className="text-xs text-muted-foreground">Not linked</span>;
        }
        return (
          <div className="text-xs">
            <div className="font-medium text-foreground">{staff.name}</div>
            {staff.role && <div className="text-[10px] text-muted-foreground capitalize">{String(staff.role).replace(/_/g, " ")}</div>}
          </div>
        );
      },
    },
    {
      key: "isActive",
      header: "Status",
      sortable: true,
      render: (u: User) => (
        <Badge variant={u.isActive ? "default" : "secondary"} className={u.isActive ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/10 text-xs px-2.5 py-0.5 rounded-lg font-medium" : "text-xs px-2.5 py-0.5 rounded-lg font-medium"}>
          {u.isActive ? "Active" : "Disabled"}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      sortable: false,
      render: (u: User) => (
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            onClick={() => handleOpenEdit(u)}
            disabled={!canUpdateUsers}
            className="bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-xl py-1 px-3 flex items-center justify-center gap-1.5 transition-all font-sans text-xs font-semibold"
          >
            <Edit3 className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
            <span>Configure Access</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActivityUser(u)}
            className="rounded-xl py-1 px-2.5 flex items-center justify-center gap-1 text-xs font-semibold"
            title="View full chronological history of ALL actions performed by this user"
          >
            <Activity className="h-3.5 w-3.5 text-indigo-500" />
            <span>Activity</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setHistoryUser(u)}
            className="rounded-xl py-1 px-2.5 flex items-center justify-center gap-1 text-xs font-semibold"
            title="View full role, assignment, and employment history"
          >
            <History className="h-3.5 w-3.5 text-amber-500" />
            <span>History</span>
          </Button>
        </div>
      ),
    },
  ], [geoMaps, canUpdateUsers]);

  return (
    <div className="p-6 space-y-6 w-full animate-in fade-in duration-300">
      {/* Header section with rich dark theme elements */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-6 mb-8">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-indigo-500/10 rounded-2xl text-indigo-500 dark:text-indigo-400">
              <Users className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-foreground font-sans">User Access Administration</h1>
              <p className="text-muted-foreground text-sm mt-1">Configure granular multitenant roles, individual permission overrides, and administrative row-level geographic scopes.</p>
            </div>
          </div>
        </div>
        <Button
          onClick={() => {
            setAddEmail("");
            setAddFirstName("");
            setAddLastName("");
            setAddRoles(["facility_clerk"]);
            setAddIsActive(true);
            setAddProvinceId(null);
            setAddDistrictId(null);
            setAddFacilityId(null);
            setIsAdding(true);
          }}
          className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl py-2.5 px-5 flex items-center gap-2 shadow-lg shadow-indigo-600/10 self-start md:self-auto font-sans font-semibold text-sm"
          data-testid="btn-add-user"
        disabled={!canCreateUsers}
        >
          <Plus className="h-4 w-4" />
          <span>Add New User</span>
        </Button>
      </div>

      {/* Main interface with modern layout */}
      <Tabs defaultValue="users" className="w-full space-y-6">
        <TabsList className="bg-secondary border border-border p-1 rounded-2xl w-fit flex gap-2">
          <TabsTrigger value="users" className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold flex items-center gap-1.5 px-4 py-2 text-xs">
            <Users className="h-4 w-4" />
            Users Access Registry
          </TabsTrigger>
          <TabsTrigger value="roles" disabled={!canManageRoles} className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold flex items-center gap-1.5 px-4 py-2 text-xs">
            <Shield className="h-4 w-4" />
            Custom Roles Manager
          </TabsTrigger>
          <TabsTrigger value="permissions" disabled={!canManagePermissions} className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold flex items-center gap-1.5 px-4 py-2 text-xs" data-testid="tab-permissions">
            <Lock className="h-4 w-4" />
            Permissions Registry
          </TabsTrigger>
          <TabsTrigger value="activity" className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold flex items-center gap-1.5 px-4 py-2 text-xs" data-testid="tab-activity">
            <Activity className="h-4 w-4" />
            Activity Log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-6 mt-4">
          <div className="grid grid-cols-1 gap-6">
            {/* Search filter bar + export */}
            <div className="flex items-center gap-3 flex-wrap">
              <div className="relative w-full max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search users by name or email..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 bg-background border-border text-foreground placeholder:text-muted-foreground focus:border-indigo-500 rounded-xl"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportRows([]);
                  setImportHeaderError(null);
                  setImportFileName("");
                  setIsImporting(true);
                }}
                className="rounded-xl gap-1.5"
                data-testid="btn-import-csv"
              >
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => exportUsersCsv(filteredUsers, provinces as any[], districts as any[], facilities as any[])}
                className="rounded-xl gap-1.5"
                data-testid="btn-export-csv"
              >
                <Download className="h-4 w-4" /> Export CSV
              </Button>
              <Badge variant="secondary" className="ml-auto text-xs">
                {filteredUsers.length} of {(usersList || []).length} users
              </Badge>
            </div>

            {/* Geo cascade filter (Province → District → Facility) */}
            <GeoCascadeFilter
              provinceId={geoFilterProvinceId}
              districtId={geoFilterDistrictId}
              facilityId={geoFilterFacilityId}
              onProvinceChange={setGeoFilterProvinceId}
              onDistrictChange={setGeoFilterDistrictId}
              onFacilityChange={setGeoFilterFacilityId}
              showFacility
              provinces={provinces}
              districts={districts}
              facilities={facilities}
              testIdPrefix="users"
            />

            {/* User table/cards */}
            {loadingUsers ? (
              <div className="flex flex-col items-center justify-center p-12 bg-card rounded-3xl border border-border min-h-[300px]">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-500 dark:border-indigo-400"></div>
                <p className="text-muted-foreground text-sm mt-4">Retrieving active user records...</p>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="text-center p-12 bg-card rounded-3xl border border-border">
                <Users className="h-12 w-12 text-muted-foreground/50 mx-auto mb-4" />
                <h3 className="text-lg font-semibold text-foreground">No active users found</h3>
                <p className="text-muted-foreground text-sm mt-1">Try modifying your active query or search criteria.</p>
              </div>
            ) : (
              <DataTable
                data={filteredUsers}
                columns={columns}
                searchable={false}
                pageSize={10}
                emptyMessage="No active users found"
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="roles" className="space-y-6">
          <div className="flex justify-between items-center gap-4 flex-wrap">
            <div>
              <h3 className="text-lg font-bold text-foreground">Custom Role Definitions</h3>
              <p className="text-muted-foreground text-xs">Create, update, and manage dynamic role capabilities and associated system permission scopes.</p>
            </div>
            <Button
              onClick={() => {
                setNewRoleCode("");
                setNewRoleName("");
                setNewRolePermissions([]);
                setIsAddingRole(true);
              }}
              className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl py-2 px-4 flex items-center gap-1.5 text-xs font-semibold"
              data-testid="btn-add-role"
            >
              <Plus className="h-4 w-4" />
              <span>Add Custom Role</span>
            </Button>
          </div>

          {loadingRoles ? (
            <div className="flex flex-col items-center justify-center p-12 bg-card rounded-3xl border border-border min-h-[200px]">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500"></div>
              <p className="text-muted-foreground text-xs mt-3">Loading custom role definitions...</p>
            </div>
          ) : (dbRoles || []).length === 0 ? (
            <div className="text-center p-12 bg-card rounded-3xl border border-border">
              <Shield className="h-12 w-12 text-muted-foreground/50 mx-auto mb-4" />
              <h3 className="text-base font-semibold text-foreground">No custom roles defined</h3>
              <p className="text-muted-foreground text-xs mt-1">Click "Add Custom Role" to define new access levels.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {(dbRoles || []).map((role: any) => {
                const isSystemRole = ["facility_clerk", "facility_in_charge", "district_manager", "provincial_coordinator", "gis_specialist", "national_admin", "facility_partner", "district_partner", "provincial_partner", "national_partner", "national_manager"].includes(role.code);
                const rolePerms = Array.isArray(role.permissions) ? (role.permissions as string[]) : [];

                return (
                  <div
                    key={role.id}
                    className="bg-card rounded-3xl border border-border p-6 flex flex-col justify-between hover:border-border/80 dark:hover:border-white/20 transition-all duration-300 shadow-md group"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-base font-bold text-foreground capitalize">{role.name}</h4>
                            {isSystemRole && (
                              <Badge variant="secondary" className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/10 text-[9px] py-0 px-1.5 rounded">
                                System Default
                              </Badge>
                            )}
                          </div>
                          <code className="text-[10px] text-muted-foreground/80 font-mono block mt-0.5">{role.code}</code>
                        </div>
                        <div className="p-2 bg-indigo-500/10 rounded-xl text-indigo-500 dark:text-indigo-400 shrink-0">
                          <Shield className="h-4 w-4" />
                        </div>
                      </div>

                      <div className="mb-6 pt-3 border-t border-border">
                        <span className="text-[10px] text-muted-foreground/80 block mb-2 uppercase tracking-wider font-semibold">Assigned Permissions ({rolePerms.length})</span>
                        <div className="flex flex-wrap gap-1 max-h-[120px] overflow-y-auto pr-1">
                          {rolePerms.length === 0 ? (
                            <span className="text-xs text-muted-foreground italic">No permissions assigned</span>
                          ) : (
                            rolePerms.map((perm: string) => (
                              <Badge key={perm} variant="outline" className="bg-secondary/40 text-foreground/80 border-border text-[10px] py-0 px-2 rounded-md capitalize">
                                {perm.replace(/_/g, " ")}
                              </Badge>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-3 border-t border-border/60">
                      <Button
                        onClick={() => {
                          setSelectedRole(role);
                          setEditRoleName(role.name);
                          setEditRolePermissions(rolePerms);
                          setIsEditingRole(true);
                        }}
                        className="flex-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-xl py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-indigo-500" />
                        Configure Role
                      </Button>
                      {!isSystemRole && (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            if (confirm(`Are you sure you want to permanently delete custom role ${role.name}? Users assigned this role will lose its associated permissions.`)) {
                              deleteRoleMutation.mutate(role.id);
                            }
                          }}
                          disabled={deleteRoleMutation.isPending}
                          className="px-3 border border-destructive/20 text-destructive hover:bg-destructive/10 rounded-xl"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>


        <TabsContent value="permissions" className="space-y-6 mt-4">
          <div className="flex justify-between items-center gap-4 flex-wrap">
            <div>
              <h3 className="text-lg font-bold text-foreground">Permissions Registry</h3>
              <p className="text-muted-foreground text-xs mt-0.5">
                All system-level permissions. Assign these to roles in the Custom Roles Manager or per-user in Configure Access.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                onClick={() => {
                  setNewPermCode("");
                  setNewPermName("");
                  setNewPermDesc("");
                  setIsAddingPermission(true);
                }}
                className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl py-2 px-4 flex items-center gap-1.5 text-xs font-semibold"
                data-testid="btn-add-permission"
              >
                <Plus className="h-4 w-4" />
                <span>Add Custom Permission</span>
              </Button>
              <Badge variant="secondary" className="text-xs">
                {permissionsList.length} permissions
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {permissionsList.map((perm) => {
              // Compute which system roles have this permission via the dbRoles list
              const rolesWithPerm = (dbRoles || []).filter((r: any) =>
                Array.isArray(r.permissions) && r.permissions.includes(perm.value)
              );
              const isSystemPerm = ["manage_users", "view_reports", "edit_microplans", "plan_sessions", "execute_sessions", "manage_stock", "conduct_supervision"].includes(perm.value.toLowerCase());

              return (
                <div
                  key={perm.value}
                  className="bg-card rounded-2xl border border-border p-4 flex flex-col justify-between gap-3 hover:border-indigo-500/40 transition-all duration-200 shadow-sm group"
                  data-testid={`perm-card-${perm.value}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-foreground leading-tight">{perm.label}</p>
                          {isSystemPerm && (
                            <Badge variant="secondary" className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/10 text-[9px] py-0 px-1.5 rounded">
                              System Default
                            </Badge>
                          )}
                        </div>
                        <code className="text-[10px] font-mono text-muted-foreground/70 mt-0.5 block">{perm.value}</code>
                      </div>
                      <div className="p-1.5 bg-indigo-500/10 rounded-lg shrink-0">
                        <Lock className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed mt-2">{perm.desc}</p>
                    {rolesWithPerm.length > 0 && (
                      <div className="pt-2 border-t border-border/60 mt-2">
                        <span className="text-[10px] text-muted-foreground/70 uppercase tracking-wider font-semibold block mb-1.5">Granted to</span>
                        <div className="flex flex-wrap gap-1">
                          {rolesWithPerm.map((r: any) => (
                            <Badge key={r.code} variant="outline" className="text-[10px] px-1.5 py-0 bg-indigo-500/5 text-indigo-600 dark:text-indigo-300 border-indigo-500/20 capitalize rounded-md">
                              {r.name || r.code}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-border/60 mt-auto opacity-0 group-hover:opacity-100 transition-opacity">
                    <Button
                      onClick={() => {
                        setEditPermId(perm.id || null);
                        setEditPermCode(perm.value);
                        setEditPermName(perm.label);
                        setEditPermDesc(perm.desc);
                        setIsEditingPermission(true);
                      }}
                      className="flex-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-xl py-1 text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <Edit3 className="h-3 w-3 text-indigo-500" />
                      <span>Edit</span>
                    </Button>
                    {!isSystemPerm && (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          if (confirm(`Are you sure you want to permanently delete permission ${perm.label}? Roles and users assigned this override will lose access.`)) {
                            deletePermissionMutation.mutate(perm.id!);
                          }
                        }}
                        disabled={deletePermissionMutation.isPending}
                        className="px-2.5 h-7 border border-destructive/20 text-destructive hover:bg-destructive/10 rounded-xl"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </TabsContent>


        <TabsContent value="activity" className="space-y-4 mt-4">
          <ActivityLogPanel users={usersList || []} />
        </TabsContent>
      </Tabs>

      {/* Editing Dialog Modal */}
      {selectedUser && (
        <Dialog open={isEditing} onOpenChange={setIsEditing}>
          <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6 font-sans">
            <DialogHeader className="mb-6">
              <DialogTitle className="text-2xl font-extrabold text-foreground flex items-center gap-2">
                <Shield className="h-6 w-6 text-indigo-500 dark:text-indigo-400" />
                Access Configuration Panel
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Configure roles, granular permissions, and administrative boundaries for <strong>{selectedUser.firstName || selectedUser.email}</strong>.
              </DialogDescription>
            </DialogHeader>

            <Tabs defaultValue="general" className="w-full space-y-6">
              <TabsList className="bg-secondary border border-border p-1 rounded-2xl w-full grid grid-cols-5">
                <TabsTrigger value="general" className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold">
                  1. General Info
                </TabsTrigger>
                <TabsTrigger value="roles" disabled={!canAssignRoles} className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold">
                  2. Multi-Roles
                </TabsTrigger>
                <TabsTrigger value="permissions" disabled={!canAssignPermissions} className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold">
                  3. Overrides
                </TabsTrigger>
                <TabsTrigger value="scopes" className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold">
                  4. Geographic Scopes
                </TabsTrigger>
                <TabsTrigger value="activity" className="rounded-xl text-muted-foreground data-[state=active]:bg-indigo-600 data-[state=active]:text-white data-[state=active]:shadow font-semibold" data-testid="tab-user-activity">
                  5. Activity
                </TabsTrigger>
              </TabsList>

              {/* TABS: General Info */}
              <TabsContent value="general" className="space-y-4">
                <div className="bg-secondary/50 p-5 rounded-2xl border border-border space-y-4">
                  <h4 className="text-sm font-bold text-foreground uppercase tracking-wider mb-2.5 flex items-center gap-2">
                    <Users className="h-4 w-4 text-indigo-500" />
                    User General Details
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">First Name</label>
                      <Input
                        value={userFirstName}
                        onChange={(e) => setUserFirstName(e.target.value)}
                        placeholder="e.g. John"
                        className="bg-background border-border text-foreground rounded-xl"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">Last Name</label>
                      <Input
                        value={userLastName}
                        onChange={(e) => setUserLastName(e.target.value)}
                        placeholder="e.g. Doe"
                        className="bg-background border-border text-foreground rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">Email Address</label>
                    <Input
                      value={userEmail}
                      onChange={(e) => setUserEmail(e.target.value)}
                      placeholder="e.g. john.doe@health.gov"
                      className="bg-background border-border text-foreground rounded-xl"
                    />
                  </div>

                  {/* Active switch */}
                  <div className="flex items-center justify-between p-3 rounded-xl border bg-background">
                    <div className="space-y-0.5">
                      <span className="text-sm font-bold text-foreground">User Active Status</span>
                      <span className="text-xs text-muted-foreground block">Toggle to enable or disable system login access</span>
                    </div>
                    <Switch
                      checked={userIsActive}
                      onCheckedChange={setUserIsActive}
                      className="data-[state=checked]:bg-indigo-600"
                    />
                  </div>

                  {/* User Primary Scoped Cascade (Province -> District -> Facility) */}
                  <div className="space-y-3 rounded-xl border p-4 bg-background">
                    <span className="text-xs font-bold text-indigo-500 uppercase tracking-wider block">Primary Scoped Locations</span>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-muted-foreground">Province</label>
                        <select
                          value={userProvinceId?.toString() ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseInt(e.target.value) : null;
                            setUserProvinceId(val);
                            setUserDistrictId(null);
                            setUserFacilityId(null);
                          }}
                          className="w-full bg-secondary border border-border rounded-xl p-2 text-sm text-foreground focus:ring-indigo-500"
                        >
                          <option value="">Global / Select Province</option>
                          {(provinces || []).map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-muted-foreground">District</label>
                        <select
                          value={userDistrictId?.toString() ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseInt(e.target.value) : null;
                            setUserDistrictId(val);
                            setUserFacilityId(null);
                          }}
                          disabled={!userProvinceId}
                          className="w-full bg-secondary border border-border rounded-xl p-2 text-sm text-foreground focus:ring-indigo-500 disabled:opacity-50"
                        >
                          <option value="">Select District</option>
                          {(districts || [])
                            .filter(d => Number(d.provinceId) === Number(userProvinceId))
                            .map(d => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))
                          }
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-muted-foreground">Facility</label>
                        <select
                          value={userFacilityId?.toString() ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseInt(e.target.value) : null;
                            setUserFacilityId(val);
                          }}
                          disabled={!userDistrictId}
                          className="w-full bg-secondary border border-border rounded-xl p-2 text-sm text-foreground focus:ring-indigo-500 disabled:opacity-50"
                        >
                          <option value="">Select Facility</option>
                          {(facilities || [])
                            .filter(f => Number(f.districtId) === Number(userDistrictId))
                            .map(f => (
                              <option key={f.id} value={f.id}>{f.name}</option>
                            ))
                          }
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Reset password (national/platform admins only) */}
                  {canManagePasswords && (
                    <div className="pt-4 border-t border-border mt-4 space-y-2">
                      <span className="text-sm font-bold text-foreground flex items-center gap-1.5">
                        <KeyRound className="h-4 w-4 text-indigo-500" />
                        Reset Password
                      </span>
                      <span className="text-xs text-muted-foreground block">
                        Set a new sign-in password for {userFirstName || selectedUser.email}. They can change it later from their account menu. Min 8 characters — share it securely.
                      </span>
                      <div className="flex items-center gap-2 pt-1">
                        <div className="relative flex-1">
                          <Input
                            type={showAdminPassword ? "text" : "password"}
                            value={resetPasswordValue}
                            onChange={(e) => setResetPasswordValue(e.target.value)}
                            placeholder="New password"
                            autoComplete="new-password"
                            className="bg-background border-border text-foreground rounded-xl pr-12"
                            data-testid="input-reset-password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAdminPassword((s) => !s)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                            aria-label={showAdminPassword ? "Hide password" : "Show password"}
                          >
                            {showAdminPassword ? "Hide" : "Show"}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            if (resetPasswordValue.length < 8) {
                              toast({ title: "Password too short", description: "The new password must be at least 8 characters.", variant: "destructive" });
                              return;
                            }
                            resetPasswordMutation.mutate({ email: selectedUser.email || "", password: resetPasswordValue });
                          }}
                          disabled={resetPasswordMutation.isPending || !resetPasswordValue}
                          className="rounded-xl font-semibold text-xs px-4 py-2 whitespace-nowrap"
                          data-testid="button-reset-password"
                        >
                          {resetPasswordMutation.isPending ? "Setting..." : "Set Password"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Super Admin access (existing Super Admins only) */}
                  {isPlatformAdmin && (
                    <div className="pt-4 border-t border-border mt-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-sm font-bold text-foreground flex items-center gap-1.5">
                          <Shield className="h-4 w-4 text-indigo-500" />
                          Super Admin access
                        </span>
                        <span className="text-xs text-muted-foreground block">
                          {(selectedUser as any)?.isPlatformAdmin
                            ? "This user can access and switch between all countries."
                            : "This user is limited to their home country. Grant Super Admin to allow cross-country access."}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          const next = !(selectedUser as any)?.isPlatformAdmin;
                          const verb = next ? "grant" : "revoke";
                          if (
                            confirm(
                              `Are you sure you want to ${verb} Super Admin (all-country access) ${next ? "to" : "from"} ${userFirstName || selectedUser.email}?`,
                            )
                          ) {
                            platformAdminMutation.mutate({ userId: selectedUser.id, isPlatformAdmin: next });
                          }
                        }}
                        disabled={platformAdminMutation.isPending}
                        className="rounded-xl font-semibold text-xs px-4 py-2 whitespace-nowrap"
                        data-testid="button-toggle-super-admin"
                      >
                        {platformAdminMutation.isPending
                          ? "Saving..."
                          : (selectedUser as any)?.isPlatformAdmin
                          ? "Revoke Super Admin"
                          : "Make Super Admin"}
                      </Button>
                    </div>
                  )}

                  {/* Red zone: Delete User Account */}
                  <div className="pt-4 border-t border-destructive/20 mt-4 flex items-center justify-between">
                    <div>
                      <span className="text-sm font-bold text-destructive flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4 text-destructive" />
                        Danger Zone
                      </span>
                      <span className="text-xs text-muted-foreground block">Permanently delete user profile and access scopes.</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        if (confirm(`Are you absolutely sure you want to permanently delete user ${userFirstName || selectedUser.email}? This action cannot be undone.`)) {
                          deleteUserMutation.mutate(selectedUser.id);
                        }
                      }}
                      disabled={deleteUserMutation.isPending || !canDeactivateUsers}
                      className="border-destructive/40 text-destructive hover:bg-destructive/10 font-semibold text-xs px-4 py-2"
                    >
                      {deleteUserMutation.isPending ? "Deleting Account..." : "Delete User Account"}
                    </Button>
                  </div>
                </div>
              </TabsContent>

              {/* TABS: Roles Setup */}
              <TabsContent value="roles" className="space-y-4">
                <div className="bg-secondary/50 p-5 rounded-2xl border border-border">
                  <h4 className="text-sm font-bold text-foreground uppercase tracking-wider mb-2.5 flex items-center gap-2">
                    <Shield className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                    Select Active Roles
                  </h4>
                  <p className="text-muted-foreground text-xs mb-4">A user may belong to multiple roles concurrently. Active permissions will be dynamically aggregated across all checked roles.</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeRolesList.map(role => {
                      const active = assignedRoles.includes(role.value);
                      return (
                        <div
                          key={role.value}
                          onClick={() => toggleRole(role.value)}
                          className={`p-4 rounded-xl border flex items-center justify-between cursor-pointer transition-all duration-200 ${
                            active
                              ? "bg-indigo-500/10 border-indigo-500 text-foreground"
                              : "bg-background border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                          }`}
                        >
                          <span className="font-semibold text-sm">{role.label}</span>
                          <div className={`h-5 w-5 rounded-lg border flex items-center justify-center transition-colors ${
                            active ? "bg-indigo-600 border-indigo-600 text-white" : "border-input"
                          }`}>
                            {active && <Check className="h-3.5 w-3.5" />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </TabsContent>

              {/* TABS: Custom Permissions Overrides */}
              <TabsContent value="permissions" className="space-y-4">
                <div className="bg-secondary/50 p-5 rounded-2xl border border-border">
                  <h4 className="text-sm font-bold text-foreground uppercase tracking-wider mb-2.5 flex items-center gap-2">
                    <Shield className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                    Permission Custom Toggles
                  </h4>
                  <p className="text-muted-foreground text-xs mb-4">Configure user-specific custom overrides. Switches indicate explicit access bounds (toggled on represents user-level override grants).</p>

                  <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2">
                    {permissionsList.map(perm => {
                      const basePerms = getBasePermissions(assignedRoles);
                      const isInherited = basePerms.includes(perm.value);
                      const isOverridden = permissionOverrides.includes(perm.value);
                      const hasAccess = isInherited || isOverridden;

                      return (
                        <div
                          key={perm.value}
                          className="flex items-start justify-between p-3.5 rounded-xl bg-background border border-border hover:bg-accent/40 transition-colors"
                        >
                          <div className="pr-4">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-foreground">{perm.label}</span>
                              {isInherited && (
                                <Badge className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 text-[10px] py-0 px-2 rounded">
                                  Inherited from Role
                                </Badge>
                              )}
                              {isOverridden && (
                                <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] py-0 px-2 rounded">
                                  Custom Override
                                </Badge>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground block mt-0.5">{perm.desc}</span>
                          </div>

                          <Switch
                            checked={hasAccess}
                            disabled={isInherited} // Can't toggle off inherited permissions via override switches
                            onCheckedChange={() => togglePermission(perm.value)}
                            className="data-[state=checked]:bg-indigo-600"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </TabsContent>

              {/* TABS: Row-Level Geographic Data Access Scopes */}
              <TabsContent value="scopes" className="space-y-4">
                <div className="bg-secondary/50 p-5 rounded-2xl border border-border">
                  <h4 className="text-sm font-bold text-foreground uppercase tracking-wider mb-2.5 flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                    Row-Level Geographical Boundaries
                  </h4>
                  <p className="text-muted-foreground text-xs mb-4">Constrain data visibility at the database row-level. Select specific locations this user is locked to. If left empty, default single-hierarchy locks will apply.</p>

                  <div className="space-y-6">
                    {/* Province level scope */}
                    <div>
                      <span className="text-xs font-bold text-indigo-500 dark:text-indigo-300 uppercase tracking-wider block mb-2">Provinces Grid Scope</span>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                        {(provinces || []).map(p => {
                          const active = scopeProvinces.includes(p.id);
                          return (
                            <div
                              key={p.id}
                              onClick={() => toggleProvinceScope(p.id)}
                              className={`p-2 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                                active ? "bg-emerald-500/10 border-emerald-500 text-foreground font-bold" : "bg-background border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                              }`}
                            >
                              <span>{p.name}</span>
                              {active && <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* District level scope */}
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-bold text-sky-500 dark:text-sky-300 uppercase tracking-wider block">Districts Grid Scope</span>
                        <Input
                          placeholder="Filter districts..."
                          value={districtSearch}
                          onChange={(e) => setDistrictSearch(e.target.value)}
                          className="max-w-[200px] h-7 bg-background border-border text-xs rounded-lg placeholder:text-muted-foreground/60 text-foreground focus-visible:ring-indigo-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 max-h-[140px] overflow-y-auto pr-1">
                        {(() => {
                          const filteredDistricts = (districts || []).filter(d =>
                            scopeProvinces.length === 0 || scopeProvinces.includes(Number(d.provinceId))
                          );
                          const activeD = filteredDistricts.filter(d => scopeDistricts.includes(d.id));
                          const inactiveD = filteredDistricts.filter(d => !scopeDistricts.includes(d.id));
                          const list = districtSearch
                            ? filteredDistricts.filter(d => d.name.toLowerCase().includes(districtSearch.toLowerCase()) || scopeDistricts.includes(d.id))
                            : [...activeD, ...inactiveD.slice(0, 15)];

                          if (list.length === 0) {
                            return <div className="text-xs text-muted-foreground/75 col-span-3 py-2 text-center">No matching districts found</div>;
                          }

                          return list.map(d => {
                            const active = scopeDistricts.includes(d.id);
                            return (
                              <div
                                key={d.id}
                                onClick={() => toggleDistrictScope(d.id)}
                                className={`p-2 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                                  active ? "bg-emerald-500/10 border-emerald-500 text-foreground font-bold" : "bg-background border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                }`}
                              >
                                <span>{d.name}</span>
                                {active && <Check className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />}
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Facility level scope */}
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-bold text-amber-500 dark:text-amber-300 uppercase tracking-wider block">Facilities Clinic Scope</span>
                        <Input
                          placeholder="Filter facilities..."
                          value={facilitySearch}
                          onChange={(e) => setFacilitySearch(e.target.value)}
                          className="max-w-[200px] h-7 bg-background border-border text-xs rounded-lg placeholder:text-muted-foreground/60 text-foreground focus-visible:ring-indigo-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 max-h-[160px] overflow-y-auto pr-1">
                        {(() => {
                          const parentDistrictIds = new Set(
                            (districts || [])
                              .filter(d => scopeProvinces.includes(Number(d.provinceId)))
                              .map(d => d.id)
                          );
                          const filteredFacilities = (facilities || []).filter(f => {
                            if (scopeDistricts.length > 0) {
                              return scopeDistricts.includes(Number(f.districtId));
                            }
                            if (scopeProvinces.length > 0) {
                              return parentDistrictIds.has(Number(f.districtId));
                            }
                            return true;
                          });
                          const activeF = filteredFacilities.filter(f => scopeFacilities.includes(f.id));
                          const inactiveF = filteredFacilities.filter(f => !scopeFacilities.includes(f.id));
                          const list = facilitySearch
                            ? filteredFacilities.filter(f => f.name.toLowerCase().includes(facilitySearch.toLowerCase()) || scopeFacilities.includes(f.id)).slice(0, 30)
                            : [...activeF, ...inactiveF.slice(0, 15)];

                          if (list.length === 0) {
                            return <div className="text-xs text-muted-foreground/75 col-span-3 py-2 text-center">No matching facilities found</div>;
                          }

                          return list.map(f => {
                            const active = scopeFacilities.includes(f.id);
                            return (
                              <div
                                key={f.id}
                                onClick={() => toggleFacilityScope(f.id)}
                                className={`p-2 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                                  active ? "bg-emerald-500/10 border-emerald-500 text-foreground font-bold" : "bg-background border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                }`}
                              >
                                <span className="truncate pr-1">{f.name}</span>
                                {active && <Check className="h-3 w-3 flex-shrink-0 text-emerald-500 dark:text-emerald-400" />}
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="activity" className="space-y-4">
                <div className="rounded-xl border bg-muted/20 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-foreground">Link User Account to Health Facility Staff Record</div>
                    <div className="text-muted-foreground">
                      Last logged in: <strong className="font-mono">{(selectedUser as any).lastLoginAt ? new Date((selectedUser as any).lastLoginAt).toLocaleString() : "Never"}</strong>
                    </div>
                  </div>
                  <select
                    aria-label="Linked staff member"
                    value={String((selectedUser as any).linkedStaff?.id ?? "")}
                    disabled={staffLinkMutation.isPending}
                    onChange={(e) => {
                      const val = e.target.value;
                      staffLinkMutation.mutate({
                        userId: selectedUser.id,
                        staffId: val ? Number(val) : null,
                      });
                    }}
                    className="rounded-xl border bg-background px-3 py-1.5 text-xs min-w-[240px]"
                  >
                    <option value="">— Not linked to a staff member —</option>
                    {tenantStaff.map((s: any) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name}{s.role ? ` (${String(s.role).replace(/_/g, " ")})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <UserActivityProfile user={selectedUser} />
              </TabsContent>
            </Tabs>

            <DialogFooter className="mt-8 border-t border-border pt-4 flex gap-2 justify-end">
              <Button
                onClick={() => {
                  setIsEditing(false);
                  setSelectedUser(null);
                }}
                className="bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-xl px-4 py-2 font-sans font-semibold text-sm"
              >
                Cancel Changes
              </Button>
              <Button
                onClick={handleSave}
                disabled={updateAccessMutation.isPending}
                className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-6 py-2 font-sans font-semibold text-sm shadow-md"
              >
                {updateAccessMutation.isPending ? "Applying Access Parameters..." : "Save Configured Access"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Full Per-User Activity History Dialog (Admin & Owner) */}
      <Dialog open={!!activityUser} onOpenChange={(open) => { if (!open) setActivityUser(null); }}>
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold flex items-center gap-2">
              <Activity className="h-5 w-5 text-indigo-500" />
              Full Activity History — {activityUser ? (`${activityUser.firstName || ""} ${activityUser.lastName || ""}`.trim() || activityUser.email) : ""}
            </DialogTitle>
            <DialogDescription>
              Complete audit log of all actions, record changes, and page visits performed by this user. Last logged in:{" "}
              <strong>{(activityUser as any)?.lastLoginAt ? new Date((activityUser as any).lastLoginAt).toLocaleString() : "Never"}</strong>
            </DialogDescription>
          </DialogHeader>
          {activityUser && <UserActivityProfile user={activityUser} />}
        </DialogContent>
      </Dialog>

      {/* CSV bulk import dialog */}
      <Dialog open={isImporting} onOpenChange={(o) => { if (!importInFlight) setIsImporting(o); }}>
        <DialogContent className="max-w-3xl bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold flex items-center gap-2">
              <Upload className="h-5 w-5" /> Bulk import users
            </DialogTitle>
            <DialogDescription>
              Upload a CSV file to create multiple users at once. Required column: Email.
              Optional columns: First Name, Last Name, Role, Province, District, Facility.
              Province / district / facility names are matched case-insensitively against your boundaries.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="users-import-file"
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportFileChosen(f);
                  e.target.value = "";
                }}
                data-testid="input-import-file"
              />
              <Button
                type="button"
                variant="default"
                onClick={() => document.getElementById("users-import-file")?.click()}
                disabled={importInFlight}
                className="rounded-xl gap-1.5"
                data-testid="btn-choose-import-file"
              >
                <Upload className="h-4 w-4" /> Choose CSV file
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={downloadImportTemplate}
                disabled={importInFlight}
                className="rounded-xl gap-1.5"
                data-testid="btn-download-template"
              >
                <Download className="h-4 w-4" /> Download template
              </Button>
              {importFileName && (
                <span className="text-sm text-muted-foreground truncate max-w-[16rem]">
                  {importFileName}
                </span>
              )}
            </div>

            {importHeaderError && (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {importHeaderError}
              </div>
            )}

            {importRows.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="secondary">{importRows.length} rows parsed</Badge>
                  <Badge variant="outline" className="border-emerald-500 text-emerald-700 dark:text-emerald-400">
                    {importRows.filter((r) => r.status === "pending" || r.status === "ok").length} valid
                  </Badge>
                  <Badge variant="outline" className="border-destructive text-destructive">
                    {importRows.filter((r) => r.status === "error").length} skipped
                  </Badge>
                </div>
                <div className="max-h-80 overflow-auto rounded-md border border-border">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-muted/50">
                      <tr className="text-left">
                        <th className="px-2 py-1.5 w-10">#</th>
                        <th className="px-2 py-1.5">Email</th>
                        <th className="px-2 py-1.5">Name</th>
                        <th className="px-2 py-1.5">Role</th>
                        <th className="px-2 py-1.5">Scope</th>
                        <th className="px-2 py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.map((r) => (
                        <tr key={r.rowIndex} className="border-t border-border">
                          <td className="px-2 py-1.5 text-muted-foreground">{r.rowIndex}</td>
                          <td className="px-2 py-1.5">{r.email}</td>
                          <td className="px-2 py-1.5">{[r.firstName, r.lastName].filter(Boolean).join(" ") || "—"}</td>
                          <td className="px-2 py-1.5">{r.role || "facility_clerk"}</td>
                          <td className="px-2 py-1.5 text-muted-foreground">
                            {[r.provinceName, r.districtName, r.facilityName].filter(Boolean).join(" › ") || "—"}
                          </td>
                          <td className="px-2 py-1.5">
                            {r.status === "ok" && (
                              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                <Check className="h-3 w-3" /> {r.message}
                              </span>
                            )}
                            {r.status === "error" && (
                              <span className="inline-flex items-center gap-1 text-destructive" title={r.message}>
                                <X className="h-3 w-3" /> {r.message}
                              </span>
                            )}
                            {r.status === "pending" && (
                              <span className="text-muted-foreground">ready</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsImporting(false)}
              disabled={importInFlight}
              data-testid="btn-cancel-import"
            >
              Close
            </Button>
            <Button
              onClick={commitImport}
              disabled={
                importInFlight ||
                importRows.filter((r) => r.status === "pending").length === 0
              }
              data-testid="btn-commit-import"
              className="gap-1.5"
            >
              {importInFlight ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Importing…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Create {importRows.filter((r) => r.status === "pending").length} user(s)
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Adding Dialog Modal */}
      <Dialog open={isAdding} onOpenChange={setIsAdding}>
        <DialogContent className="max-w-xl bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6 font-sans">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold text-foreground flex items-center gap-2">
              <Plus className="h-6 w-6 text-indigo-500" />
              Add New User Account
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Register a new administrative or healthcare program user with specific role and location scope locks.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">First Name</label>
                <Input
                  value={addFirstName}
                  onChange={(e) => setAddFirstName(e.target.value)}
                  placeholder="e.g. Alice"
                  className="bg-background border-border text-foreground rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Last Name</label>
                <Input
                  value={addLastName}
                  onChange={(e) => setAddLastName(e.target.value)}
                  placeholder="e.g. Smith"
                  className="bg-background border-border text-foreground rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">Email Address *</label>
              <Input
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                placeholder="e.g. alice.smith@health.gov"
                className="bg-background border-border text-foreground rounded-xl"
              />
            </div>

            {/* Role dropdown selection */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">Primary User Role</label>
              <select
                value={addRoles[0] || "facility_clerk"}
                onChange={(e) => setAddRoles([e.target.value])}
                className="w-full bg-secondary border border-border rounded-xl p-2.5 text-sm text-foreground focus:ring-indigo-500"
              >
                {activeRolesList.map(role => (
                  <option key={role.value} value={role.value}>{role.label}</option>
                ))}
              </select>
            </div>

            {/* Optional initial password (national/platform admins only) */}
            {canManagePasswords && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Initial Password (optional)</label>
                <div className="relative">
                  <Input
                    type={showAdminPassword ? "text" : "password"}
                    value={addPassword}
                    onChange={(e) => setAddPassword(e.target.value)}
                    placeholder="Leave blank to set later"
                    autoComplete="new-password"
                    className="bg-background border-border text-foreground rounded-xl pr-9"
                    data-testid="input-add-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((s) => !s)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                    aria-label={showAdminPassword ? "Hide password" : "Show password"}
                  >
                    {showAdminPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  If set, the user can sign in with their email and this password right away (min 8 characters). Share it securely.
                </p>
              </div>
            )}

            {/* User Primary Scoped Cascade (Province -> District -> Facility) */}
            <div className="space-y-3 rounded-xl border p-4 bg-secondary/30">
              <span className="text-xs font-bold text-indigo-500 uppercase tracking-wider block">Scope Location Scopes</span>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Province</label>
                  <select
                    value={addProvinceId?.toString() ?? ""}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : null;
                      setAddProvinceId(val);
                      setAddDistrictId(null);
                      setAddFacilityId(null);
                    }}
                    className="w-full bg-background border border-border rounded-xl p-2 text-sm text-foreground focus:ring-indigo-500"
                  >
                    <option value="">Global / Select Province</option>
                    {(provinces || []).map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">District</label>
                  <select
                    value={addDistrictId?.toString() ?? ""}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : null;
                      setAddDistrictId(val);
                      setAddFacilityId(null);
                    }}
                    disabled={!addProvinceId}
                    className="w-full bg-background border border-border rounded-xl p-2 text-sm text-foreground focus:ring-indigo-500 disabled:opacity-50"
                  >
                    <option value="">Select District</option>
                    {(districts || [])
                      .filter(d => Number(d.provinceId) === Number(addProvinceId))
                      .map(d => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))
                    }
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Facility</label>
                  <select
                    value={addFacilityId?.toString() ?? ""}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : null;
                      setAddFacilityId(val);
                    }}
                    disabled={!addDistrictId}
                    className="w-full bg-background border border-border rounded-xl p-2 text-sm text-foreground focus:ring-indigo-500 disabled:opacity-50"
                  >
                    <option value="">Select Facility</option>
                    {(facilities || [])
                      .filter(f => Number(f.districtId) === Number(addDistrictId))
                      .map(f => (
                        <option key={f.id} value={f.id}>{f.name}</option>
                      ))
                    }
                  </select>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="mt-6 border-t border-border pt-4 flex gap-2 justify-end">
            <Button
              onClick={() => setIsAdding(false)}
              variant="outline"
              className="rounded-xl px-4 py-2 font-sans font-semibold text-sm"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!addEmail.trim()) {
                  toast({ title: "Email required", description: "Please supply a valid email address.", variant: "destructive" });
                  return;
                }
                if (addPassword && addPassword.length < 8) {
                  toast({ title: "Password too short", description: "The initial password must be at least 8 characters.", variant: "destructive" });
                  return;
                }
                createUserMutation.mutate({
                  email: addEmail,
                  firstName: addFirstName,
                  lastName: addLastName,
                  roles: addRoles,
                  isActive: addIsActive,
                  provinceId: addProvinceId,
                  districtId: addDistrictId,
                  facilityId: addFacilityId,
                  password: canManagePasswords && addPassword ? addPassword : undefined,
                });
              }}
              disabled={createUserMutation.isPending || !canCreateUsers}
              className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-6 py-2 font-sans font-semibold text-sm shadow-md"
            >
              {createUserMutation.isPending ? "Creating User..." : "Register User"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dynamic Add Role Modal */}
      <Dialog open={isAddingRole} onOpenChange={setIsAddingRole}>
        <DialogContent className="max-w-xl bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6 font-sans">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-foreground flex items-center gap-2">
              <Plus className="h-5 w-5 text-indigo-500" />
              Define New Custom Role
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Create a custom role with a specific system name, key code, and assigned functional permissions.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Role Name *</label>
                <Input
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="e.g. Senior Supervisor"
                  className="bg-background border-border text-foreground rounded-xl text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Role Key Code *</label>
                <Input
                  value={newRoleCode}
                  onChange={(e) => setNewRoleCode(e.target.value)}
                  placeholder="e.g. senior_supervisor"
                  className="bg-background border-border text-foreground rounded-xl font-mono text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground block mb-1">Select Associated Permissions</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[220px] overflow-y-auto pr-1">
                {permissionsList.map(perm => {
                  const active = newRolePermissions.includes(perm.value);
                  return (
                    <div
                      key={perm.value}
                      onClick={() => {
                        setNewRolePermissions(prev =>
                          prev.includes(perm.value)
                            ? prev.filter(p => p !== perm.value)
                            : [...prev, perm.value]
                        );
                      }}
                      className={`p-2.5 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                        active ? "bg-indigo-500/10 border-indigo-500 text-foreground font-bold" : "bg-background border-border text-muted-foreground hover:bg-accent"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <span className="block truncate">{perm.label}</span>
                        <span className="text-[9px] text-muted-foreground block truncate">{perm.desc}</span>
                      </div>
                      <div className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                        active ? "bg-indigo-600 border-indigo-600 text-white" : "border-input"
                      }`}>
                        {active && <Check className="h-3 w-3" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <DialogFooter className="mt-6 border-t border-border pt-4 flex gap-2 justify-end">
            <Button
              onClick={() => setIsAddingRole(false)}
              variant="outline"
              className="rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!newRoleName.trim() || !newRoleCode.trim()) {
                  toast({ title: "Validation failed", description: "Role Name and Key Code are required.", variant: "destructive" });
                  return;
                }
                createRoleMutation.mutate({
                  name: newRoleName.trim(),
                  code: newRoleCode.trim().toLowerCase().replace(/\s+/g, "_"),
                  permissions: newRolePermissions,
                });
              }}
              disabled={createRoleMutation.isPending}
              className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2 text-xs font-semibold shadow-md"
            >
              {createRoleMutation.isPending ? "Creating Role..." : "Create Role"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dynamic Edit Role Modal */}
      {selectedRole && (
        <Dialog open={isEditingRole} onOpenChange={setIsEditingRole}>
          <DialogContent className="max-w-xl bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6 font-sans">
            <DialogHeader>
              <DialogTitle className="text-xl font-extrabold text-foreground flex items-center gap-2">
                <Shield className="h-5 w-5 text-indigo-500" />
                Configure Custom Role: {selectedRole.name}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Modify display name and toggle access permissions for custom role <strong>{selectedRole.code}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Role Name *</label>
                <Input
                  value={editRoleName}
                  onChange={(e) => setEditRoleName(e.target.value)}
                  placeholder="e.g. Senior Coordinator"
                  className="bg-background border-border text-foreground rounded-xl text-sm"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-muted-foreground block mb-1">Select Associated Permissions</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[220px] overflow-y-auto pr-1">
                  {permissionsList.map(perm => {
                    const active = editRolePermissions.includes(perm.value);
                    return (
                      <div
                        key={perm.value}
                        onClick={() => {
                          setEditRolePermissions(prev =>
                            prev.includes(perm.value)
                              ? prev.filter(p => p !== perm.value)
                              : [...prev, perm.value]
                          );
                        }}
                        className={`p-2.5 rounded-lg border text-xs cursor-pointer flex items-center justify-between transition-colors ${
                          active ? "bg-indigo-500/10 border-indigo-500 text-foreground font-bold" : "bg-background border-border text-muted-foreground hover:bg-accent"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <span className="block truncate">{perm.label}</span>
                          <span className="text-[9px] text-muted-foreground block truncate">{perm.desc}</span>
                        </div>
                        <div className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                          active ? "bg-indigo-600 border-indigo-600 text-white" : "border-input"
                        }`}>
                          {active && <Check className="h-3 w-3" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <DialogFooter className="mt-6 border-t border-border pt-4 flex gap-2 justify-end">
              <Button
                onClick={() => {
                  setIsEditingRole(false);
                  setSelectedRole(null);
                }}
                variant="outline"
                className="rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!editRoleName.trim()) {
                    toast({ title: "Validation failed", description: "Role display name is required.", variant: "destructive" });
                    return;
                  }
                  updateRoleMutation.mutate({
                    id: selectedRole.id,
                    name: editRoleName.trim(),
                    permissions: editRolePermissions,
                  });
                }}
                disabled={updateRoleMutation.isPending}
                className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2 text-xs font-semibold shadow-md"
              >
                {updateRoleMutation.isPending ? "Saving Role..." : "Save Role Configuration"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {/* Dynamic Add Permission Modal */}
      <Dialog open={isAddingPermission} onOpenChange={setIsAddingPermission}>
        <DialogContent className="max-w-xl bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6 font-sans">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-foreground flex items-center gap-2">
              <Plus className="h-5 w-5 text-indigo-500" />
              Define New Custom Permission
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Create a custom permission with a display label, unique key code, and explanation description.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Permission Name *</label>
                <Input
                  value={newPermName}
                  onChange={(e) => setNewPermName(e.target.value)}
                  placeholder="e.g. Export Reports"
                  className="bg-background border-border text-foreground rounded-xl text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Permission Key Code *</label>
                <Input
                  value={newPermCode}
                  onChange={(e) => setNewPermCode(e.target.value)}
                  placeholder="e.g. export_reports"
                  className="bg-background border-border text-foreground rounded-xl font-mono text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Description</label>
              <Input
                value={newPermDesc}
                onChange={(e) => setNewPermDesc(e.target.value)}
                placeholder="e.g. Allows downloading raw PDF or Excel report files"
                className="bg-background border-border text-foreground rounded-xl text-sm"
              />
            </div>
          </div>

          <DialogFooter className="mt-6 border-t border-border pt-4 flex gap-2 justify-end">
            <Button
              onClick={() => setIsAddingPermission(false)}
              variant="outline"
              className="rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!newPermName.trim() || !newPermCode.trim()) {
                  toast({ title: "Validation failed", description: "Permission Name and Key Code are required.", variant: "destructive" });
                  return;
                }
                createPermissionMutation.mutate({
                  code: newPermCode.trim().toLowerCase().replace(/\s+/g, "_"),
                  name: newPermName.trim(),
                  description: newPermDesc.trim(),
                });
              }}
              disabled={createPermissionMutation.isPending}
              className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2 text-xs font-semibold shadow-md"
            >
              {createPermissionMutation.isPending ? "Creating..." : "Create Permission"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dynamic Edit Permission Modal */}
      {isEditingPermission && (
        <Dialog open={isEditingPermission} onOpenChange={setIsEditingPermission}>
          <DialogContent className="max-w-xl bg-card border border-border text-foreground rounded-3xl shadow-2xl p-6 font-sans">
            <DialogHeader>
              <DialogTitle className="text-xl font-extrabold text-foreground flex items-center gap-2">
                <Lock className="h-5 w-5 text-indigo-500" />
                Configure Permission: {editPermCode}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Modify display label and descriptive details for this user permission.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Permission Name *</label>
                <Input
                  value={editPermName}
                  onChange={(e) => setEditPermName(e.target.value)}
                  placeholder="e.g. Export Reports"
                  className="bg-background border-border text-foreground rounded-xl text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Description</label>
                <Input
                  value={editPermDesc}
                  onChange={(e) => setEditPermDesc(e.target.value)}
                  placeholder="e.g. Allows downloading raw PDF or Excel report files"
                  className="bg-background border-border text-foreground rounded-xl text-sm"
                />
              </div>
            </div>

            <DialogFooter className="mt-6 border-t border-border pt-4 flex gap-2 justify-end">
              <Button
                onClick={() => {
                  setIsEditingPermission(false);
                  setEditPermId(null);
                }}
                variant="outline"
                className="rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!editPermName.trim()) {
                    toast({ title: "Validation failed", description: "Permission Name is required.", variant: "destructive" });
                    return;
                  }
                  if (editPermId !== null) {
                    updatePermissionMutation.mutate({
                      id: editPermId,
                      name: editPermName.trim(),
                      description: editPermDesc.trim(),
                    });
                  }
                }}
                disabled={updatePermissionMutation.isPending}
                className="bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl px-5 py-2 text-xs font-semibold shadow-md"
              >
                {updatePermissionMutation.isPending ? "Saving..." : "Save Configuration"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Entity History Drawer for Users */}
      <EntityHistoryDrawer
        isOpen={!!historyUser}
        onClose={() => setHistoryUser(null)}
        entityType="user"
        entityId={historyUser?.id || ""}
        entityName={historyUser ? `${historyUser.firstName} ${historyUser.lastName}` : ""}
      />
    </div>
  );
}
