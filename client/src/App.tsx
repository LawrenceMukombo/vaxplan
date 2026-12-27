import { Switch, Route, useParams, Redirect } from "wouter";
import { navigate } from "wouter/use-browser-location";
import { Component, useEffect, lazy, Suspense, type ReactNode, type ErrorInfo } from "react";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { CountryThemeController } from "@/components/CountryThemeController";
import { AutoTranslateController } from "@/components/AutoTranslateController";
import { I18nProvider } from "@/lib/i18n";
import { SyncStatus } from "@/components/SyncStatus";
import { ConflictBadge } from "@/components/ConflictBadge";
import { useDeviceTokenBootstrap } from "@/hooks/useDeviceTokenBootstrap";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { useAnalyticsTracker } from "@/hooks/useAnalyticsTracker";
import { UserMenu } from "@/components/UserMenu";
import { GlobalSearch } from "@/components/GlobalSearch";
import { OnlinePresence } from "@/components/OnlinePresence";
import { NotificationBell } from "@/components/NotificationBell";
import { useAuth } from "@/hooks/useAuth";
import {
  isPublicUnauthenticatedPath,
  unauthenticatedCanonicalPath,
} from "@/lib/urlPrivacy";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuery } from "@tanstack/react-query";
import { IdleTimeoutController } from "@/components/IdleTimeoutController";
import Landing from "@/pages/Landing";
import LoginPage from "@/pages/Login";
import NotFound from "@/pages/not-found";
import { TenantSwitcher } from "@/components/TenantSwitcher";
import { InstallPrompt } from "@/components/InstallPrompt";
import { UpdateBanner } from "@/components/UpdateBanner";
import { OfflineBanner } from "@/components/OfflineBanner";
import { APP_VERSION } from "@/lib/version";
import { useUnmappedAntigenWarnings } from "@/hooks/useUnmappedAntigenWarnings";
import { useProximityConflictWarnings } from "@/hooks/useProximityConflictWarnings";
import { HeartPulse, ShieldCheck } from "lucide-react";
import {
  getOfflineAuthMessage,
  getLogoutState,
  clearLogoutState,
  LOGOUT_BROADCAST_KEY,
  LOGOUT_CHANNEL,
} from "./lib/authSession";
import { flushPendingServerLogout, performClientLogout } from "./lib/logout";
import { canAccessClientLogbook, canAccessDefaulterList, canAccessHisIntegrations, canAccessSessionPlanning, canAccessUserManagement, canPlanSessions } from "@/lib/accessControl";
import type { User } from "@shared/schema";
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const PartnerEnquiriesAdmin = lazy(() => import("@/pages/PartnerEnquiriesAdmin"));
const PartnersPage = lazy(() =>
  import("@/pages/InstitutionalSite").then((module) => ({ default: module.PartnersPage })),
);
const DemoPage = lazy(() =>
  import("@/pages/InstitutionalSite").then((module) => ({ default: module.DemoPage })),
);
const PartnershipConceptPage = lazy(() =>
  import("@/pages/InstitutionalSite").then((module) => ({ default: module.PartnershipConceptPage })),
);
const MapPage = lazy(() => import("@/pages/MapPage"));
const Facilities = lazy(() => import("@/pages/Facilities"));
const Population = lazy(() => import("@/pages/Population"));
const SessionPlanning = lazy(() => import("@/pages/SessionPlanning"));
const SessionsHub = lazy(() => import("@/pages/SessionsHub"));
const MasterSessionCalendar = lazy(() =>
  import("@/pages/MasterSessionCalendar").then((module) => ({ default: module.MasterSessionCalendar })),
);
const HardToReach = lazy(() => import("@/pages/HardToReach"));
// BudgetPlanning / VaccineCalculator / SocialMobilization are no longer
// mounted as standalone pages - those concerns are now Steps 9 / 6 / 7 of the
// Microplan Wizard. The /budget, /vaccines, /mobilization routes redirect to
// the wizard (see <PreserveQueryRedirect> below).
const Approvals = lazy(() => import("@/pages/Approvals"));
const Supervision = lazy(() => import("@/pages/Supervision"));
const SupervisionTemplates = lazy(() => import("@/pages/SupervisionTemplates"));
const Settings = lazy(() => import("@/pages/Settings"));
const Help = lazy(() => import("@/pages/Help"));
const Signup = lazy(() => import("@/pages/Signup"));
const UserManagement = lazy(() => import("@/pages/UserManagement"));
const StaffManagement = lazy(() => import("@/pages/StaffManagement"));
const SignupRequests = lazy(() => import("@/pages/SignupRequests"));
const CountryOnboarding = lazy(() => import("@/pages/CountryOnboarding"));
const BoundaryManager = lazy(() => import("@/pages/BoundaryManager"));
const CustomLayers = lazy(() => import("@/pages/CustomLayers"));
const ClientLogbook = lazy(() => import("@/pages/ClientLogbook"));
const Defaulters = lazy(() => import("@/pages/Defaulters"));
const StockLedger = lazy(() => import("@/pages/StockLedger"));
const ColdChainInventory = lazy(() => import("@/pages/ColdChainInventory"));
const SessionDayPlans = lazy(() => import("@/pages/SessionDayPlans"));
const SessionHistory = lazy(() => import("@/pages/SessionHistory"));
const HisIntegrations = lazy(() => import("@/pages/HisIntegrations"));
const MissedCommunities = lazy(() => import("@/pages/MissedCommunities"));
const MicroplanWizard = lazy(() => import("@/pages/MicroplanWizard"));
const MicroplanList = lazy(() => import("@/pages/MicroplanList"));
const PlanHealth = lazy(() => import("@/pages/PlanHealth"));
const PlanningActions = lazy(() => import("@/pages/PlanningActions"));
const PlanningEvidence = lazy(() => import("@/pages/PlanningEvidence"));
const FieldReadiness = lazy(() => import("@/pages/FieldReadiness"));
const Notifications = lazy(() => import("@/pages/Notifications"));
const VgieDashboard = lazy(() => import("@/pages/vgie/Dashboard"));
const VgieMapView = lazy(() => import("@/pages/vgie/MapView"));
const VgieSettlements = lazy(() => import("@/pages/vgie/Settlements"));
const VgieSettlementDetail = lazy(() => import("@/pages/vgie/SettlementDetail"));
const VgieRecommendations = lazy(() => import("@/pages/vgie/Recommendations"));
const VgieAlerts = lazy(() => import("@/pages/vgie/Alerts"));
const StandardsAlignment = lazy(() => import("@/pages/StandardsAlignment"));
const GlobalStandardsHub = lazy(() => import("@/pages/GlobalStandardsHub"));
const DqaWorkspace = lazy(() => import("@/pages/DqaWorkspace"));
const LqasWorkspace = lazy(() => import("@/pages/LqasWorkspace"));
const RolloutCalculator = lazy(() => import("@/pages/RolloutCalculator"));
const GisIntelligence = lazy(() => import("@/pages/GisIntelligence"));
const DropoutRates = lazy(() => import("@/pages/DropoutRates"));
const ZeroDoseVillages = lazy(() => import("@/pages/ZeroDoseVillages"));
const ReconcileUnmappedVaccines = lazy(() => import("@/pages/ReconcileUnmappedVaccines"));
const AnnualNationalPlan = lazy(() => import("@/pages/AnnualNationalPlan"));
const MicroplanPrintView = lazy(() => import("@/pages/MicroplanPrintView"));
const DataSources = lazy(() => import("@/pages/DataSources"));
const FieldTeams = lazy(() => import("@/pages/FieldTeams"));
const ImmunizationSchedule = lazy(() => import("@/pages/ImmunizationSchedule"));
const Reports = lazy(() => import("@/pages/Reports"));
const ApiReference = lazy(() => import("@/pages/ApiReference"));
const IndicatorManual = lazy(() => import("@/pages/IndicatorManual"));
const SupervisionTools = lazy(() => import("@/pages/SupervisionTools"));
const PCE = lazy(() => import("@/pages/PCE"));
const HouseToHouse = lazy(() => import("@/pages/HouseToHouse"));
const ModuleDisabled = lazy(() => import("@/pages/ModuleDisabled"));
const Surveillance = lazy(() => import("@/pages/Surveillance"));
const WikiEditor = lazy(() => import("@/pages/WikiEditor"));
const CatalogueAdmin = lazy(() => import("@/pages/CatalogueAdmin"));
const PublicVaxCard = lazy(() => import("@/pages/PublicVaxCard"));
const ResearchHubPage = lazy(() => import("@/pages/ResearchHub"));
const TemporalHistory = lazy(() => import("@/pages/TemporalHistory"));
const RiskAssessmentList = lazy(() => import("@/pages/risk/RiskAssessmentList"));
const RiskResultsWorkspace = lazy(() => import("@/pages/risk/RiskResultsWorkspace"));
const ChwFieldWorkspace = lazy(() => import("@/pages/ChwFieldWorkspace"));
const DesktopOfflineHub = lazy(() => import("@/pages/DesktopOfflineHub"));
const CampaignSummarySheets = lazy(() => import("@/pages/CampaignSummarySheets"));
const CampaignRealTimeDashboard = lazy(() => import("@/pages/CampaignRealTimeDashboard"));
const CampaignReadiness = lazy(() => import("@/pages/CampaignReadiness"));
const BudgetPlanning = lazy(() => import("@/pages/BudgetPlanning"));
const VaccineCalculator = lazy(() => import("@/pages/VaccineCalculator"));
const SocialMobilization = lazy(() => import("@/pages/SocialMobilization"));
import { DEFAULT_MODULES } from "@/lib/modules";

function PreserveQueryRedirect({ to }: { to: string }) {
  const search = typeof window !== "undefined" ? window.location.search : "";
  return <Redirect to={`${to}${search}`} />;
}
function SessionPlanningDetailRoute({ planTypeFilter }: { planTypeFilter: "routine" | "campaign" }) {
  const params = useParams<{ id: string }>();
  const id = params?.id ? Number(params.id) : NaN;
  if (!Number.isFinite(id)) return <NotFound />;
  return <SessionPlanning planTypeFilter={planTypeFilter} lockedMicroplanId={id} />;
}
function AccessDeniedPage({ moduleName }: { moduleName: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="max-w-md rounded-lg border bg-card p-8 text-center shadow-sm">
        <ShieldCheck className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="mt-2 text-sm text-muted-foreground">You do not have permission to access {moduleName}.</p>
      </div>
    </div>
  );
}

function RouteFallback() {
  return (
    <div className="flex h-full w-full items-center justify-center p-8">
      <div className="space-y-4 text-center">
        <Skeleton className="h-12 w-12 rounded-full mx-auto" />
        <Skeleton className="h-4 w-32 mx-auto" />
      </div>
    </div>
  );
}
function OfflineAuthLockScreen() {
  return <LoginPage />;
}

function UnauthenticatedUrlGuard() {
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading || user || typeof window === "undefined") return;

    const { pathname, search, hash } = window.location;
    const canonicalPath = unauthenticatedCanonicalPath(pathname, search);
    const containsAddressDetails = Boolean(search || hash || pathname !== canonicalPath);
    if (!containsAddressDetails) return;

    if (!isPublicUnauthenticatedPath(pathname)) {
      try {
        sessionStorage.setItem("vaxplan_login_redirect", `${pathname}${search}${hash}`);
      } catch {}
    }

    window.history.replaceState({}, document.title, canonicalPath);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [isLoading, user]);

  return null;
}
// Public, unauthenticated chrome for pages that are meant to be viewable
// without signing in (e.g. the Data Sources & Acknowledgements page). Provides
// a slim header that links back to the landing page and a small footer.
function PublicPageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <a href="/" className="flex items-center gap-3" data-testid="link-public-home">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-semibold text-sm">VaxPlan</span>
              <span className="text-xs text-muted-foreground">
                Health microplanning for Ministries
              </span>
            </div>
          </a>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <a
              href="/"
              className="text-sm text-primary hover:underline"
              data-testid="link-public-back-home"
            >
              {"<- Back to home"}
            </a>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
// Gate for the public Data Sources route. Authenticated users get the full
// in-app shell (so the sidebar link keeps working), while signed-out visitors
// get a public, read-only version inside the slim public chrome.
function DataSourcesGate() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <div className="space-y-4 text-center">
          <Skeleton className="h-12 w-12 rounded-full mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }
  if (user) {
    return <AuthenticatedLayout />;
  }
  return (
    <PublicPageShell>
      <Suspense fallback={<RouteFallback />}>
        <DataSources />
      </Suspense>
    </PublicPageShell>
  );
}
// Gate for the public Help route. Authenticated users get the full in-app
// shell (sidebar, etc.) so the Help link in the sidebar still works, while
// non-signed-in visitors see the same page inside the slim public chrome -
// no login required.
function HelpGate() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <div className="space-y-4 text-center">
          <Skeleton className="h-12 w-12 rounded-full mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }
  if (user) {
    return <AuthenticatedLayout />;
  }
  return (
    <PublicPageShell>
      <Suspense fallback={<RouteFallback />}>
        <Help />
      </Suspense>
    </PublicPageShell>
  );
}
function RolloutCalculatorGate() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <div className="space-y-4 text-center">
          <Skeleton className="h-12 w-12 rounded-full mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }
  if (user) {
    return <AuthenticatedLayout />;
  }
  return (
    <PublicPageShell>
      <Suspense fallback={<RouteFallback />}>
        <RolloutCalculator />
      </Suspense>
    </PublicPageShell>
  );
}
// VgieGate removed: VGIE routes now render within the main AuthenticatedRouter shell.
function AuthenticatedRouter({ user }: { user: User }) {
  const { data: tenant } = useQuery<any>({
    queryKey: ["/api/me/tenant"],
    retry: false,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (tenant) {
      localStorage.setItem("vaxplan_active_tenant", JSON.stringify(tenant));
    }
  }, [tenant]);
  const modules = {
    ...DEFAULT_MODULES,
    ...(tenant?.settings?.modules || {})
  };
  return (
    <Suspense fallback={<RouteFallback />}>
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/flow">
        {(modules.routine !== false || modules.campaigns !== false) ? <MicroplanWizard /> : <ModuleDisabled moduleName="Microplan Wizard" />}
      </Route>
      <Route path="/microplan/new">
        {(modules.routine !== false || modules.campaigns !== false) ? <MicroplanWizard /> : <ModuleDisabled moduleName="Microplan Wizard" />}
      </Route>
      <Route path="/map">
        {modules.map !== false ? <MapPage /> : <ModuleDisabled moduleName="Map View" />}
      </Route>
      <Route path="/settlements">
        {modules.settlementIntel !== false ? <VgieSettlements /> : <ModuleDisabled moduleName="Settlements" />}
      </Route>
      <Route path="/settlements/:id">
        {modules.settlementIntel !== false ? <VgieSettlementDetail /> : <ModuleDisabled moduleName="Settlements" />}
      </Route>
      <Route path="/facilities">
        {modules.facilities !== false ? <Facilities /> : <ModuleDisabled moduleName="Facilities" />}
      </Route>
      <Route path="/facilities/outreach-map">
        {modules.facilities !== false ? <Facilities initialTab="outreach-posts" initialView="map" /> : <ModuleDisabled moduleName="Facilities" />}
      </Route>
      <Route path="/outreach-map">
        {modules.facilities !== false ? <Facilities initialTab="outreach-posts" initialView="map" /> : <ModuleDisabled moduleName="Facilities" />}
      </Route>
      <Route path="/develop-microplan">
        {modules.routine !== false ? <PreserveQueryRedirect to="/microplans/routine" /> : <ModuleDisabled moduleName="Routine Microplan" />}
      </Route>
      <Route path="/population">
        {modules.population !== false ? <Population /> : <ModuleDisabled moduleName="Population Hub" />}
      </Route>
      {/* Task #51: routine + campaign routes now mount the unified Microplan
          Builder wizard with planType pre-selected. The old SessionPlanning
          page stays available via /sessions for users who prefer the legacy
          standalone workspace. */}
      {/* Routine + SIA entries both render the Microplan Flow wizard. The
          prePlanType prop locks the type chooser in Step 1 and switches
          the header badge / default name accordingly. */}
      <Route path="/microplans/routine">
        {modules.routine !== false ? <MicroplanList planType="routine" /> : <ModuleDisabled moduleName="Routine Microplan" />}
      </Route>
      <Route path="/microplans/routine/:id">
        {modules.routine !== false ? <MicroplanWizard prePlanType="routine" /> : <ModuleDisabled moduleName="Routine Microplan" />}
      </Route>
      <Route path="/microplans/campaigns">
        {modules.campaigns !== false ? <MicroplanList planType="campaign" /> : <ModuleDisabled moduleName="SIA Campaigns" />}
      </Route>
      <Route path="/campaigns/summary-sheets">
        {modules.campaignSummaries !== false ? <CampaignSummarySheets /> : <ModuleDisabled moduleName="Campaign Summary Sheets" />}
      </Route>
      <Route path="/campaigns/realtime-dashboard">
        {modules.campaignDashboard !== false ? <CampaignRealTimeDashboard /> : <ModuleDisabled moduleName="Real-Time Campaign Dashboard" />}
      </Route>
      <Route path="/campaigns/readiness">
        {modules.campaignReadiness !== false ? <CampaignReadiness /> : <ModuleDisabled moduleName="Readiness Assessment" />}
      </Route>
      <Route path="/field-readiness">
        {modules.campaignReadiness !== false ? <CampaignReadiness /> : <ModuleDisabled moduleName="Readiness Assessment" />}
      </Route>
      <Route path="/microplans/campaigns/:id">
        {modules.campaigns !== false ? <MicroplanWizard prePlanType="campaign" /> : <ModuleDisabled moduleName="SIA Campaigns" />}
      </Route>
      <Route path="/microplans/:id/print">
        {modules.routine !== false || modules.campaigns !== false ? <MicroplanPrintView /> : <ModuleDisabled moduleName="Microplan Print View" />}
      </Route>
      {/* Back-compat: /sessions now redirects to the routine microplan workspace. */}
      <Route path="/sessions">
        {modules.sessions !== false ? (canPlanSessions(user) ? <SessionPlanning planTypeFilter="routine" /> : <AccessDeniedPage moduleName="Session Planning" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      {/* Task #50 - Routed detail mode for SessionPlanning so the unserved-place
          one-click "Plan a session here" flow lands on the New Session dialog
          with the village prefilled. */}
      <Route path="/sessions/microplan/:id">
        {modules.sessions !== false ? (canPlanSessions(user) ? <SessionPlanningDetailRoute planTypeFilter="routine" /> : <AccessDeniedPage moduleName="Session Planning" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      <Route path="/sessions/campaign/:id">
        {modules.sessions !== false ? (canPlanSessions(user) ? <SessionPlanningDetailRoute planTypeFilter="campaign" /> : <AccessDeniedPage moduleName="Session Planning" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      <Route path="/calendar">
        {modules.sessions !== false ? (canAccessSessionPlanning(user) ? <MasterSessionCalendar /> : <AccessDeniedPage moduleName="Calendar" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      <Route path="/session-calendar">
        <PreserveQueryRedirect to="/calendar" />
      </Route>
      <Route path="/all-sessions">
        {modules.sessions !== false ? (canAccessSessionPlanning(user) ? <SessionsHub /> : <AccessDeniedPage moduleName="Sessions Hub" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      <Route path="/plan-health" component={PlanHealth} />
      <Route path="/planning-actions" component={PlanningActions} />
      <Route path="/planning-evidence" component={PlanningEvidence} />
      <Route path="/notifications" component={Notifications} />
      <Route path="/sessions/history">
        {modules.sessions !== false ? (canAccessSessionPlanning(user) ? <SessionHistory /> : <AccessDeniedPage moduleName="Session History" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      <Route path="/admin/reconcile-vaccines" component={ReconcileUnmappedVaccines} />
      <Route path="/sessions/:id/day-plans">
        {modules.sessions !== false ? (canPlanSessions(user) ? <SessionDayPlans /> : <AccessDeniedPage moduleName="Session Day Plans" />) : <ModuleDisabled moduleName="Sessions Hub" />}
      </Route>
      <Route path="/clients/defaulters">
        {modules.defaulters !== false ? (canAccessDefaulterList(user) ? <Defaulters /> : <AccessDeniedPage moduleName="Defaulter List" />) : <ModuleDisabled moduleName="Defaulter Tracking" />}
      </Route>
      <Route path="/indicators/dropout">
        {modules.dropout !== false ? <DropoutRates /> : <ModuleDisabled moduleName="Dropout Rates" />}
      </Route>
      <Route path="/zero-dose-villages">
        <PreserveQueryRedirect to="/indicators/zero-dose" />
      </Route>
      <Route path="/indicators/zero-dose">
        {modules.zeroDose !== false ? <ZeroDoseVillages /> : <ModuleDisabled moduleName="Zero-Dose Villages" />}
      </Route>
      <Route path="/clients">
        {modules.clientLogbook !== false ? (canAccessClientLogbook(user) ? <ClientLogbook /> : <AccessDeniedPage moduleName="Client Logbook" />) : <ModuleDisabled moduleName="Client Logbook" />}
      </Route>
      <Route path="/client-logbook">
        {modules.clientLogbook !== false ? (canAccessClientLogbook(user) ? <ClientLogbook /> : <AccessDeniedPage moduleName="Client Logbook" />) : <ModuleDisabled moduleName="Client Logbook" />}
      </Route>
      <Route path="/stock">
        {modules.stock !== false ? <StockLedger /> : <ModuleDisabled moduleName="Stock Ledger" />}
      </Route>
      <Route path="/cold-chain" component={ColdChainInventory} />
      <Route path="/htr">
        {modules.htr !== false ? <HardToReach /> : <ModuleDisabled moduleName="Hard-to-Reach Scores" />}
      </Route>
      {/* Standalone Logistics & Microplanning workspaces */}
      <Route path="/budget">
        {modules.budget !== false ? <BudgetPlanning /> : <ModuleDisabled moduleName="Budget Planning" />}
      </Route>
      <Route path="/vaccines">
        {modules.calculator !== false ? <VaccineCalculator /> : <ModuleDisabled moduleName="Vaccine Calculator" />}
      </Route>
      <Route path="/mobilization">
        {modules.mobilization !== false ? <SocialMobilization /> : <ModuleDisabled moduleName="Social Mobilization" />}
      </Route>
      <Route path="/approvals" component={Approvals} />
      <Route path="/supervision">
        {modules.supervision !== false ? <Supervision /> : <ModuleDisabled moduleName="Supervision & Checklists" />}
      </Route>
      <Route path="/supervision/templates">
        {modules.supervision !== false ? <SupervisionTemplates /> : <ModuleDisabled moduleName="Supervision & Checklists" />}
      </Route>
      <Route path="/supervision-tools">
        {modules.supervision !== false ? <SupervisionTools /> : <ModuleDisabled moduleName="Supervision & Checklists" />}
      </Route>
      <Route path="/pce">
        {modules.supervision !== false ? <PCE /> : <ModuleDisabled moduleName="Supervision & Checklists" />}
      </Route>
      <Route path="/house-to-house">
        {modules.supervision !== false ? <HouseToHouse /> : <ModuleDisabled moduleName="Supervision & Checklists" />}
      </Route>
      <Route path="/admin/signups" component={SignupRequests} />
      <Route path="/admin/users">
        {canAccessUserManagement(user) ? <UserManagement /> : <AccessDeniedPage moduleName="User Management" />}
      </Route>
      <Route path="/admin/staff" component={StaffManagement} />
      <Route path="/admin/countries" component={CountryOnboarding} />
      <Route path="/admin/boundaries" component={BoundaryManager} />
      <Route path="/admin/custom-layers" component={CustomLayers} />
      <Route path="/admin/catalogue" component={CatalogueAdmin} />
      <Route path="/immunization-schedule" component={ImmunizationSchedule} />
      <Route path="/admin/partners" component={PartnerEnquiriesAdmin} />
      <Route path="/admin/wiki" component={WikiEditor} />
      <Route path="/his-integrations">
        {modules.interop !== false ? (canAccessHisIntegrations(user) ? <HisIntegrations /> : <AccessDeniedPage moduleName="HIS Integrations" />) : <ModuleDisabled moduleName="HIS Interoperability" />}
      </Route>
      <Route path="/chw-field" component={ChwFieldWorkspace} />
      <Route path="/desktop-hub" component={DesktopOfflineHub} />
      <Route path="/missed-communities">
        {modules.missedCommunities !== false ? <MissedCommunities /> : <ModuleDisabled moduleName="Missed Communities" />}
      </Route>
      <Route path="/standards-alignment" component={StandardsAlignment} />
      <Route path="/global-standards">{() => <GlobalStandardsHub defaultTab="aefi" />}</Route>
      <Route path="/aefi">{() => <GlobalStandardsHub defaultTab="aefi" />}</Route>
      <Route path="/cold-chain/temperatures">{() => <GlobalStandardsHub defaultTab="cold-chain" />}</Route>
      <Route path="/dqa" component={DqaWorkspace} />
      <Route path="/lqas" component={LqasWorkspace} />
      <Route path="/sia/lqas" component={LqasWorkspace} />
      <Route path="/rollout-calculator" component={RolloutCalculator} />
      <Route path="/gis-intelligence">{() => <GisIntelligence defaultTab="voronoi" />}</Route>
      <Route path="/national-plan" component={AnnualNationalPlan} />
      <Route path="/data-sources" component={DataSources} />
      <Route path="/field-teams">
        {modules.fieldTeams !== false ? <FieldTeams /> : <ModuleDisabled moduleName="Field Teams" />}
      </Route>
      <Route path="/reports" component={Reports} />
      <Route path="/indicators/manual" component={IndicatorManual} />
      <Route path="/api-reference" component={ApiReference} />
      <Route path="/surveillance" component={Surveillance} />
      <Route path="/risk-assessments" component={RiskAssessmentList} />
      <Route path="/risk-assessments/:id" component={RiskResultsWorkspace} />
      <Route path="/settings" component={Settings} />
      <Route path="/temporal-history" component={TemporalHistory} />
      <Route path="/help" component={Help} />
      <Route path="/research/admin" component={lazy(() => import("@/pages/ResearchAdmin"))} />
      <Route path="/vgie/recommendations" component={VgieRecommendations} />
      <Route path="/vgie/alerts" component={VgieAlerts} />
      <Route path="/sync/conflicts" component={lazy(() => import("@/pages/SyncConflicts"))} />
      <Route path="/verify" component={PublicVaxCard} />
      <Route path="/verify/:id" component={PublicVaxCard} />
      <Route path="/vaxcard" component={PublicVaxCard} />
      <Route path="/vaxcard/:id" component={PublicVaxCard} />
      <Route component={NotFound} />
    </Switch>
    </Suspense>
  );
}
function AuthenticatedLayout() {
  const { user, isLoading } = useAuth();
  useEffect(() => {
    const handleLogout = (reason = "cross_tab_logout") => {
      void performClientLogout({ reason, broadcast: false, server: false });
    };
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(LOGOUT_CHANNEL);
      channel.onmessage = (event) => {
        if (event.data?.type === "LOGOUT_NOW") {
          handleLogout(event.data.reason ?? "cross_tab_logout");
        }
      };
    } catch {
      channel = null;
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== LOGOUT_BROADCAST_KEY || !event.newValue) return;
      try {
        const payload = JSON.parse(event.newValue);
        if (payload?.type === "LOGOUT_NOW") {
          handleLogout(payload.reason ?? "cross_tab_logout");
        }
      } catch {
        handleLogout("cross_tab_logout");
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => {
      channel?.close();
      window.removeEventListener("storage", handleStorage);
    };
  }, []);
  // Task #106 - surface a toast when the offline outbox replays a mark-done
  // and the server reports antigen codes outside the tenant's vaccine schedule.
  useUnmappedAntigenWarnings();
  useProximityConflictWarnings();
  useDeviceTokenBootstrap(user);
  useRealtimeSync();
  useAnalyticsTracker(!!user);

  useEffect(() => {
    if (user && typeof window !== "undefined") {
      const userPref = localStorage.getItem("vaxplan_user_idle_timeout");
      if (userPref) {
        fetch("/api/auth/user-idle-timeout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idleTimeout: userPref }),
        }).catch(() => {});
      }
    }
  }, [user]);
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <div className="space-y-4 text-center">
          <Skeleton className="h-12 w-12 rounded-full mx-auto" />
          <Skeleton className="h-4 w-32 mx-auto" />
        </div>
      </div>
    );
  }
  if (!user) {
    const pathname = typeof window !== "undefined" ? window.location.pathname : "";
    const search = typeof window !== "undefined" ? window.location.search : "";
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    const logoutState = getLogoutState();
    if (offline || logoutState?.pendingServerLogout || pathname === "/login") {
      return <LoginPage />;
    }
    // Preserve the intended destination only in session storage. Never put it in
    // the signed-out URL, where facility and reporting details would be visible.
    if (pathname && pathname !== "/" && pathname !== "/landing") {
      const fullPath = `${pathname}${search}`;
      if (typeof window !== "undefined") {
        try {
          sessionStorage.setItem("vaxplan_login_redirect", fullPath);
        } catch {}
      }
      return <LoginPage />;
    }
    return <Landing />;
  }
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3.5rem",
  };
  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <IdleTimeoutController />
      <div className="flex h-screen w-full">
        <AppSidebar user={user} />
        <div className="flex flex-col flex-1 min-w-0">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[3000] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
          >
            Skip to main content
          </a>
          {/* Updated Code: Elevate z-index to z-[2000] to overlay cleanly above all maps and panels */}
          <div className="sticky top-0 z-[2000] bg-background/95 backdrop-blur border-b supports-[backdrop-filter]:bg-background/60">
            <TenantSwitcher />
            <header className="flex items-center justify-between gap-2 p-2">
              <div className="flex items-center gap-2">
                <SidebarTrigger data-testid="button-sidebar-toggle" />
                <GlobalSearch user={user} />
              </div>
              <div className="flex items-center gap-2">
                <NotificationBell />
                <ConflictBadge />
                <SyncStatus />
                <OnlinePresence />
                <LanguageSwitcher />
                <ThemeToggle />
                <span
                  className="hidden lg:inline-block font-mono text-[10px] text-muted-foreground select-none"
                  title={`VaxPlan v${APP_VERSION}`}
                  data-testid="badge-app-version"
                >
                  v{APP_VERSION}
                </span>
                <UserMenu user={user} />
              </div>
            </header>
          </div>
          <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto focus:outline-none">
            <UpdateBanner />
            <OfflineBanner />
            <AuthenticatedRouter user={user} />
          </main>
          <InstallPrompt />
        </div>
      </div>
    </SidebarProvider>
  );
}
const PublicDocsPage = lazy(() => import("@/pages/PublicDocs"));

function App() {
  const host = typeof window !== "undefined" ? window.location.hostname : "";
  const isResearch = host.startsWith("research.") || host.startsWith("reasearch.");
  const isDocs = host.startsWith("doc.") || host.startsWith("docs.");

  useEffect(() => {
    const flushLogout = () => {
      const activeUser = typeof window !== "undefined" ? localStorage.getItem("vaxplan_active_user") : null;
      if (activeUser) {
        clearLogoutState();
        return;
      }
      const logoutState = getLogoutState();
      if (logoutState?.pendingServerLogout && typeof navigator !== "undefined" && navigator.onLine) {
        flushPendingServerLogout(logoutState.reason ?? "offline_logout");
      }
    };

    flushLogout();
    window.addEventListener("online", flushLogout);
    window.addEventListener("focus", flushLogout);
    return () => {
      window.removeEventListener("online", flushLogout);
      window.removeEventListener("focus", flushLogout);
    };
  }, []);

  // Task #276 - the basemap attribution credit on every Leaflet map ends with a
  // "Data sources" link (see CARTO_POSITRON_ATTRIBUTION / CARTO_VOYAGER_ATTRIBUTION).
  // Leaflet renders attribution as raw HTML outside React, so a delegated click
  // handler intercepts that link and routes within the SPA instead of doing a
  // full page reload (better for the offline build). The anchor's plain href
  // remains a working fallback if this listener ever fails to attach.
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      // Respect new-tab / modifier-key clicks and non-primary buttons.
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const link = target?.closest<HTMLAnchorElement>(
        "a[data-data-sources-link]",
      );
      if (!link) return;
      event.preventDefault();
      navigate("/data-sources");
    };
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);
  let content;
  if (isResearch) {
    content = (
      <ThemeProvider forceTheme="light">
        <TooltipProvider>
          <div className="flex h-screen w-full font-sans bg-background text-foreground antialiased selection:bg-primary/20">
            <main className="flex-1 overflow-y-auto">
              <Suspense fallback={<RouteFallback />}>
                <Switch>
                  <Route path="/" component={ResearchHubPage} />
                  <Route path="/research" component={ResearchHubPage} />
                  <Route component={NotFound} />
                </Switch>
              </Suspense>
            </main>
          </div>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    );
  } else if (isDocs) {
    content = (
      <ThemeProvider>
        <TooltipProvider>
          <Suspense fallback={<RouteFallback />}>
            <Switch>
              <Route path="/partnership-concept" component={PartnershipConceptPage} />
              <Route path="/" component={PublicDocsPage} />
              <Route component={NotFound} />
            </Switch>
          </Suspense>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    );
  } else {
    content = (
      <ThemeProvider>
        <TooltipProvider>
          <Suspense fallback={<RouteFallback />}>
            <Switch>
              <Route path="/login" component={LoginPage} />
              <Route path="/signup" component={Signup} />
              <Route path="/partners" component={PartnersPage} />
              <Route path="/demo" component={DemoPage} />
              <Route path="/partnership-concept" component={PartnershipConceptPage} />
              <Route path="/research">
                {() => (
                  <ThemeProvider forceTheme="light">
                    <div className="min-h-screen bg-background text-foreground">
                      <ResearchHubPage />
                    </div>
                  </ThemeProvider>
                )}
              </Route>
              <Route path="/data-sources" component={DataSourcesGate} />
              <Route path="/help" component={HelpGate} />
              <Route path="/rollout-calculator" component={RolloutCalculatorGate} />
              <Route path="/verify" component={PublicVaxCard} />
              <Route path="/verify/:id" component={PublicVaxCard} />
              <Route path="/vaxcard" component={PublicVaxCard} />
              <Route path="/vaxcard/:id" component={PublicVaxCard} />
              <Route><AuthenticatedLayout /></Route>
            </Switch>
          </Suspense>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    );
  }
  return (
    <AppErrorBoundary>
      <I18nProvider>
        <AutoTranslateController />
        <QueryClientProvider client={queryClient}>
          <CountryThemeController />
          <UnauthenticatedUrlGuard />
          {content}
        </QueryClientProvider>
      </I18nProvider>
    </AppErrorBoundary>
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected rendering error" };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[AppErrorBoundary]", error, info?.componentStack);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
          <div className="max-w-md rounded-lg border bg-card p-6 shadow-sm space-y-4 text-center">
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="text-sm text-muted-foreground">
              The page encountered an unexpected error. Your offline data remains safely stored on this device.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Reload VaxPlan
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default App;
