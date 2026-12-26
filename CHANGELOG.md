# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.3.0] - 2026-12-26

### Fixed
- **Live Production Crash on `/microplans/campaigns` and `/campaigns/realtime-dashboard`:** Added missing `ShieldCheck` import from `lucide-react` in `CampaignRealTimeDashboard.tsx` that caused `ReferenceError: ShieldCheck is not defined` on both routes.

### Added
- **Public (No-Login) National, Provincial & District Rollout Plan & Budget Calculator (`/rollout-calculator`, `shared/rolloutCalculator.ts`, `RolloutCalculator.tsx`):**
  - Open public route (linked from Login footer & authenticated sidebar) supporting District, Provincial, and National rollout presets, FX conversion, editable CAPEX/OPEX/Training line items, WHO MLM Module 13 phased rollout timeline, and downloadable formula-driven multi-sheet Excel (`.xlsx`), CSV, and Print/PDF exports.
- **Full-Fledged Single & Multi-Site WHO DQA / RDQA / CB-DQR Suite (`/dqa`, `shared/dqaEngine.ts`, `DqaWorkspace.tsx`):**
  - Single-Site and Multi-Site/Multi-Level (CHW → Facility → District → Province → National) verification matrix, configurable VF tolerance bands & rubrics (`MEASURE 1–3`, `WHO CB-DQR 0–2`, `WHO DQS 0–100%`), Commodity Stock Cross-Check `d/(a+b-c)`, 3-Month Consistency, 6/8-Domain System Assessment with Radar Chart & Traffic-Light Heat Map, WHO Module 2 Discrete Desk Review (`±2SD/±3SD` & Modified Z-score outliers, Penta1:Penta3 consistency, DHS/MICS comparison), Two-Stage PPS Cluster Sampling calculator, Improvement Action Plan, and multi-sheet `.xlsx` export.
- **Full-Fledged Single & Multi-Lot WHO LQAS & RCM Intelligence Suite (`/lqas`, `shared/lqasEngine.ts`, `LqasWorkspace.tsx`):**
  - Single-Lot and Multi-Lot/Multi-District batch evaluation across WHO SIA 60-child (`6×10`), Classic LQAS (`LQAS SOP 2022` `n=12–30` complete decision-rule table with Alpha/Beta risk bands), WHO MLM 20-HH Intra-Campaign RCM, and Custom protocols; population-weighted coverage with 95% CI, automated QC flags, prioritized Mop-Up Queue, and `.xlsx` export.
- **Zero-Dose & Missed Communities Intelligence Upgrade (`client/src/lib/zeroDoseIntelligence.ts`, `ZeroDoseVillages.tsx`, `MissedCommunities.tsx`):**
  - Composite Vulnerability & Priority Index (0–100), WHO MLM Module 13 (§3.5.4) Hard-to-Reach population taxonomy filter, automated micro-intervention recommender, universal traffic-light attainment badges, and direct links to LQAS/RCM targeting.

## [2.2.0] - 2026-12-26

### Added
- **Full WHO DQA / DQS Workspace (`/dqa`, `DqaWorkspace.tsx`):**
  - 3-source verification audit (Primary Tally/Register vs. Facility Monthly Report vs. District/DHIS2 Total), 5 WHO DQS System Quality Domains (Recording, Storage & Reporting, M&E, Denominators, System Design), live Verification Factor & Quality Index preview, Traffic-Light Comparative League Table, and CSV export.
- **Direct Sidebar Discovery:** Added top-level sidebar links for **WHO LQAS & RCA** (`/sia/lqas`), **WHO DQA (Data Quality)** (`/dqa`), **AEFI Safety** (`/aefi`), **Cold Chain Temp Logs** (`/cold-chain/temperatures`), and **GIS Spatial Intelligence** (`/gis-intelligence`).
- **Country Branding, National Color Pickers, Logo/Favicon & CARTO API Key UI (`CountryBrandingSettingsCard.tsx` in Settings → Appearance & Export):**
  - Interactive 3-color national gradient picker, 1-click country presets, live top-bar preview, Country Logo & Favicon URL inputs, and masked CARTO Basemap API Key setting applied dynamically at runtime via `setRuntimeCartoApiKey()`.
- **Universal Traffic-Light Colour Standard (`TrafficLightBadge.tsx`):**
  - Applied WHO traffic-light colour badges (`🟢 ≥80%`, `🟠 60–79%`, `🔴 <60%`, plus `95–105%` DQA accuracy mode) across the **Campaign Readiness League Table** (all 5 domain columns + composite score), **WHO DQA League Table**, and **WHO LQAS Coverage Table**.

## [2.1.0] - 2026-12-26

### Added
- **Country National Themes, Gradients, Logos & Dynamic Favicons (`CountryThemeController.tsx`, `TenantSwitcher.tsx`, `AppSidebar.tsx`):**
  - Selected country automatically applies its national color gradient (`themeGradient`) across the top country bar and sidebar accent strip, displays the country/ministry logo or coat of arms in the header and sidebar, sets `:root` CSS variables (`--country-primary`, `--country-gradient`, `--country-flag-1..4`), and dynamically updates the browser tab favicon and `<title>`.
- **User Management Last-Login Timestamp, Staff Linking & Full Per-User Activity History (`migrations/0028_user_last_login_timestamp.sql`, `server/routes/users.ts`, `UserManagement.tsx`):**
  - Added `users.last_login_at` recorded on every successful sign-in and displayed with date + timestamp in the User Management registry and detail dialogs.
  - Added 1-click user-to-staff linking (`PATCH /api/users/:id/staff-link`) connecting user accounts to `facility_staff` records with a dedicated **Linked Staff** column and selector.
  - Added full per-user activity history (`GET /api/users/:id/activity` combining `audit_logs` and `page_views`) with a 1-click **Activity** button per user so admins and owners can inspect all actions, entity changes, IPs, and timestamps performed by each user.

### Fixed
- **Workflow & Wizard End-to-End Linkage Fixes:**
  - `MicroplanWizard.tsx`: Enabled linear Next navigation through Step 12 and added downstream cache invalidations (`hydration`, `sessions`, `budget-items`, `planning-actions`) on submit.
  - `MicroplanList.tsx`: Wired SIA `realtime` and `summary` tabs to `CampaignRealTimeDashboard` and `CampaignSummarySheets` instead of duplicate rollup components.
  - `Approvals.tsx`: Fixed national-level eligibility check to verify preceding provincial approval and added downstream entity cache invalidations.
  - `BoundaryManager.tsx` & `TemporalHistory.tsx`: Fixed HQ CSV upload `res.json()` runtime crash, added `provinces`/`districts` cache invalidations, and wired `asOfDate` into Temporal History queries.
  - `CountryOnboarding.tsx`, `Surveillance.tsx`, `Defaulters.tsx`, `SignupRequests.tsx`: Added missing `admin/tenants`, `surveillance/cases/kpis`, `reminders/effectiveness`, and `admin/users` cache invalidations.
  - `DesktopOfflineHub.tsx` & `SyncConflicts.tsx`: Fixed `"global"` tenantId mismatch when caching bundles, scoped conflict triage to active tenant, and wired `syncEngine.flush()` + cache invalidation on conflict retry.

## [2.0.0] - 2026-12-26

### Added
- **GIS Spatial Intelligence & Performance Suite (`/gis-intelligence`, `migrations/0027_gis_intelligence_and_sia_persistence.sql`):**
  - Native PostGIS `geom geometry(Point, 4326)` columns, automatic lat/lng sync triggers, `GiST` spatial indexes, and geolocation accuracy metadata (`coord_accuracy_m`, `coord_source`) on `facilities` and `villages`.
  - **1-Click Voronoi Auto-Catchments** (`POST /api/gis/catchments/auto-delineate`) using `ST_VoronoiPolygons` clipped to district boundaries with topology-preserving simplification (`ST_SimplifyPreserveTopology`) and population/village rollups.
  - **Automatic Polygon Collision Detection & Non-Destructive Repair** (`POST /api/gis/polygons/auto-resolve-collisions`) using `ST_MakeValid` + `ST_Difference` with dry-run scan and 1-click auto-fix while preserving polygon IDs and `created_at`.
  - **Zero-Dose Weighted Optimal Outreach Site Placement** (`POST /api/gis/outreach/optimize`) computing ranked GPS coordinates for new outreach posts.
  - **Offline-Capable Seasonal Travel-Time & Cut-Off Model** (`shared/seasonalAccessibility.ts`, `POST /api/gis/accessibility/seasonal`) supporting walking, bicycle, motorbike, and 4x4 modes across terrain/flood barriers.
  - **PostGIS MVT Vector Tiles** (`GET /api/gis/tiles/:layer/:z/:x/:y.mvt`) for 60 FPS rendering of large village/facility layers.
  - **District Offline Map Tile Pre-Downloader** (`client/src/lib/offlineTileDownloader.ts`) caching zoom 9–13 tiles directly into `vaxplan-tiles-v1`.
- **WHO Global Public Health Standards (`/global-standards`, `/aefi`, `/cold-chain/temperatures`, `/dqa`, `migrations/0026_global_standards_aefi_evm_dqa.sql`):**
  - **AEFI Pharmacovigilance:** WHO AEFI reporting, seriousness criteria, National Committee causality workflow, and VigiFlow JSON export.
  - **WHO EVM E2 Cold Chain Temperature & RTM IoT:** Manual and IoT sensor logging with automatic heat (`>8.0°C`) and freeze (`<2.0°C`) excursion alarms, plus HTTP `422` blocking of VVM Stage 3–4 or expired batches on stock issue/transfer.
  - **WHO DQA Verification Factor:** Recounted vs. reported dose audits with automatic Verification Factor (`VF`) and Accuracy Ratio calculation.
  - **SIA Readiness & WHO LQAS/RCA Persistence:** PostgreSQL-backed campaign readiness assessments and WHO LQAS lot pass/intermediate/fail + mop-up scoring.
- **Digital Health Interoperability:** Implemented **DHIS2 Tracker** (`POST /api/tracker`) in `Dhis2Adapter.pushPatient()` and added HL7 FHIR R4 `buildFhirAdverseEvent()` and `buildFhirMeasureReport()` builders.
- **Global i18n, RTL & Accessibility:** Added 6-language i18n (`en`, `fr`, `pt`, `es`, `sw`, `ar` with automatic RTL), `LanguageSwitcher`, `AppErrorBoundary`, WCAG 2.1 AA fixes (pinch-to-zoom enabled, skip link, keyboard-accessible cards, valid dialog DOM, touch-target improvements).
- **Observability, HA & Containerization:** Structured JSON logging with recursive PII/PHI redaction, `X-Request-Id` correlation IDs, `/healthz`, `/readyz`, Prometheus `/metrics`, graceful `SIGTERM`/`SIGINT` shutdown, Redis Pub/Sub WebSocket fan-out, tuned `pg.Pool`, and multi-stage non-root `Dockerfile`.

### Security & Fixes
- Locked down `/api/public/vaxcard-search` (authenticated + tenant-scoped), removed wildcard `ilike` fallback and sensitive PHI/`tenant.settings` from `/api/public/vaxcard/:id`, and added rate limiting + DOB verification on reminder subscriptions.
- Closed cross-tenant `national_admin` login bypass in `passwordAuth.ts` and enforced home-tenant defense-in-depth in `tenantResolver.ts`, `remoteSensingService.ts`, and WebSocket `realtime.ts`.
- Enforced `getGeoScope` + NRC redaction on `/api/sync/pull`, RBAC + mass-assignment protection across `surveillance.ts`, `gisPolygons.ts`, `stock.ts`, and `entity-history`, and authenticated visibility checks + disk streaming + magic-byte validation on `/uploads/research/*`.
- Replaced stubbed `Math.random()` stock forecasting with live `stock_transactions` balance queries; fixed fake sync in `ChwFieldWorkspace.tsx`; unified `sw.js` ↔ `offlineDb.ts` outbox lease & `{ mutations }` protocol; removed hardcoded CARTO API key fallback from client source.
- Optimized GIS queries with bounding-box pre-filters, private cache headers, and offline village hydration caps to prevent UI freezes.

## [1.9.4] - 2026-09-14

### Added
- Country-specific DHIS2 configuration fields, readiness testing, operator documentation, and deployment environment examples.
- Campaign summary sheets, readiness assessment, real-time campaign monitoring, target quotas, and expanded RED microplanning.
- Plan Health, Planning Actions, Planning Evidence, and Field Readiness workspaces.
- VPD surveillance and configurable geographic risk-assessment workspaces with mapped results and action links.
- Cold-chain inventory, catalogue administration, CHW field, field-team, desktop/offline, and synchronization-conflict workspaces.
- Canonical platform, developer, and offline/synchronization documentation.

### Changed
- DHIS2 aggregate synchronization now normalizes API URLs, supports ApiToken/Basic/Bearer authentication, scopes organisation units to the configured country root, and recognizes both facility DHIS2 identifier keys.
- Unified routine and campaign navigation around the microplan builder while retaining routed session-planning detail views.
- Expanded tenant module configuration, dynamic role/permission administration, geographic scope enforcement, and temporal/audit history.
- Synchronization now supports offline authentication state, batch handlers, forced retry for stuck items, warning propagation, and tenant-local cache isolation.

### Fixed
- Fixed global enterprise `DataTable` search filter to automatically derive search keys from table columns and row properties when `searchKeys` is not explicitly provided, restoring search across over 25 tables.
- Connected `StaffManagement` province and district cascade dropdowns as well as interactive KPI cards ("Active Staff", "Vaccinators", "Supervisors", "Volunteers") to the filtered staff roster and statistics summary.
- Connected the Zero-Dose Villages province, district, and facility cascade to the scoped indicator API so totals, ranked villages, selections, and map pins update together.
- Corrected the Zero-Dose Villages sidebar link and added a compatibility redirect from `/zero-dose-villages` to `/indicators/zero-dose`.
- Removed implicit DHIS2 demo fallback and placeholder production values when credentials, facility mappings, or data-element mappings are missing.
- Corrected offline queue replay, identity sequence alignment, missing production columns, and resilient sync-pull behavior.
- Corrected campaign, risk, surveillance, facility, settlement, population, map visibility, and tenant-geography edge cases.
- Restricted editable landing-page field stories to administrators.

## [1.9.2] - 2026-08-07

### Added
- **Strict Smart Location Cascade Filter (`GeoCascadeFilter`)**:
  - Enforced strict parent-to-child cascading behavior across location dropdowns (**Province** → **District** → **Health Facility**).
  - District dropdown is locked until a Province is selected; Health Facility dropdown is locked until a District is selected.
  - Downstream child options dynamically filter to strictly show **only** the direct children belonging to the active parent.
  - Clearing a parent selection immediately clears and locks all child selections.
- **Supportive Supervision Executive Scorecard (`SupervisionScorecard.tsx`)**:
  - Individual facility scorecard popup featuring facility metadata prefilling, overall traffic light badge, KPI summary tiles (Scored, Compliant, Non-compliant, Actions), section score breakdown, supervisor qualitative findings, and structured corrective action plan.
  - Native print and PDF export support (`window.print()`).
- **Comparative Supervision Scorecard Matrix (`ComparativeScorecardTable.tsx`)**:
  - Multi-level comparative table comparing supportive supervision quality scores across **Provinces**, **Districts**, and **Health Facilities**.
  - Built-in Enterprise Table features: pagination (10, 25, 50, 100), sortable headers with wrapped section titles, column picker popover, risk level dropdown, search, and CSV export.
- **Traffic Light Score Visual Standard (`@shared/supervisionChecklist`)**:
  - 🔴 **High Risk (0% – 49.9%)**: Red badge & background.
  - 🟠 **Medium Risk (50.0% – 79.9%)**: Amber badge & background.
  - 🟢 **Low Risk (80.0% – 100.0%)**: Green badge & background.
- **Streamlined Supportive Supervision Templates**:
  - Created 35-question short supportive supervision template (5 questions x 7 sections) alongside the 70-question national template.

### Fixed
- **Table Header Wrapping**: Replaced fixed text truncation on comparative matrix header cells with clean multi-line wrapping (`whitespace-normal break-words`).
- **Dynamic Province Resolution**: Facilities and districts without inline `province` strings automatically resolve their actual Province boundary via `districtId -> provinceId -> provinces` query lookup.

---

## [1.5.0] - 2026-07-21

### Added
- **Enterprise Entity History Tracking**:
  - Implemented versioning schema across Users/Staff, Health Facilities, Communities, Population Denominators, Vaccine Schedules, and Stock Reference data.
  - Built frontend history component suite (`EntityHistoryDrawer`, `TimelineComponent`, `VersionCompareModal`, `ViewAsOfDateControl`, `CreateChangeModal`, `ChangeApprovalScreen`).

---

## [1.4.0] - 2026-06-19
### Changed
- Initial introduction of the changelog feature to better track deployment versions.
