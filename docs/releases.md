# VaxPlan Release Notes & Migration Guide

This document tracks technical releases, architectural updates, database migrations, and major feature deployment notes.

---

## Release v2.3.0 (2026-12-26) — Public Rollout Calculator, Full DQA & LQAS Suites, Zero-Dose Intelligence & Campaign Crash Hotfix

### Highlights
- **Hotfix:** Restored missing `ShieldCheck` import in `CampaignRealTimeDashboard.tsx`, resolving the production ErrorBoundary crash on `/microplans/campaigns` and `/campaigns/realtime-dashboard`.
- **Public Rollout Plan & Budget Calculator (`/rollout-calculator`):** No-login-required National, Provincial, and District rollout planner and budget calculator with editable CAPEX/OPEX/Training items, WHO MLM Module 13 rollout milestones, and downloadable formula-driven Excel (`.xlsx`), CSV, and Print/PDF outputs.
- **Full-Fledged WHO DQA / RDQA / CB-DQR Suite (`/dqa`):** Single-Site & Multi-Site/Multi-Level data verification, commodity cross-checks, system assessment radar chart & heat map, WHO Module 2 Desk Review statistical outlier detection, PPS cluster sampling calculator, action plan tracker, and multi-sheet Excel export.
- **Full-Fledged WHO LQAS & RCM Intelligence Suite (`/lqas`):** Single-Lot & Multi-Lot evaluation across WHO SIA 60-child, Classic `LQAS SOP 2022` (`n=12–30` decision-rule table), 20-HH RCM, and Custom protocols with population-weighted 95% CIs, QC checks, prioritized mop-up queue, and Excel export.
- **Zero-Dose & Missed Communities Intelligence:** Composite vulnerability scoring (0–100), WHO MLM §3.5.4 hard-to-reach taxonomy filtering, automated micro-intervention recommendations, and universal traffic-light badges.

---

## Release v2.2.0 (2026-12-26) — Full WHO DQA, Traffic-Light Comparisons & Settings Branding/CARTO UI

### Highlights
- **Full WHO DQA / DQS Workspace (`/dqa`):** 3-source recount verification, 5 WHO DQS quality domains, Verification Factor & Accuracy Ratio traffic-light league table, and CSV export.
- **Direct Sidebar Links:** Direct navigation items for **WHO LQAS & RCA** (`/sia/lqas`), **WHO DQA (Data Quality)** (`/dqa`), **AEFI Safety** (`/aefi`), and **Cold Chain Temp Logs** (`/cold-chain/temperatures`).
- **Country Branding & CARTO API Key UI:** Configure national flag color gradients, country logos, browser favicons, and your authenticated CARTO API key directly under **Settings → Appearance & Export**.
- **Universal Traffic-Light Badges (`TrafficLightBadge.tsx`):** Color-coded percentage pills (`🟢 ≥80%`, `🟠 60–79%`, `🔴 <60%`) across Campaign Readiness League Table domains, DQA, and WHO LQAS.

---

## Release v2.1.0 (2026-12-26) — Workflow Linkage, User Activity & Country National Themes

### Highlights
- **Dynamic Country National Themes & Branding:** Switching countries dynamically updates the top country bar and sidebar accent with national color gradients, renders the active Ministry logo / coat of arms, updates `:root` CSS theme variables, and switches the browser favicon and page title.
- **User Management Enhancements (`migrations/0028_user_last_login_timestamp.sql`):**
  - Tracks and displays `last_login_at` (date + timestamp) for every user.
  - Links/unlinks user accounts to `facility_staff` records (`PATCH /api/users/:id/staff-link`).
  - Exposes a full chronological **User Activity History** (`GET /api/users/:id/activity` merging `audit_logs` + `page_views`) accessible in 1 click per user for admins and owners.
- **Workflow & Wizard Integrity Fixes:** Repaired stage linkage, eligibility checks, and cross-module cache invalidations across `MicroplanWizard`, `MicroplanList`, `Approvals`, `BoundaryManager`, `TemporalHistory`, `CountryOnboarding`, `Surveillance`, `Defaulters`, `SignupRequests`, `DesktopOfflineHub`, and `SyncConflicts`.

### Upgrade notes (v2.0.0 → v2.1.0)
1. Apply additive migration `migrations/0028_user_last_login_timestamp.sql` before restarting PM2.
2. Rebuild with `npm run build` and restart PM2.

---

## Release v2.0.0 (2026-12-26) — Global Standards & GIS Spatial Intelligence

### Highlights

- **GIS Spatial Intelligence & Anti-Freeze Performance:**
  - Added native PostGIS `geom geometry(Point, 4326)` columns, automatic sync triggers, `GiST` spatial indexes, and geolocation accuracy metadata (`coord_accuracy_m`, `coord_source`) via `migrations/0027_gis_intelligence_and_sia_persistence.sql`.
  - Added **1-Click Voronoi Auto-Catchments** (`POST /api/gis/catchments/auto-delineate`), **Automatic Polygon Collision Detection & Non-Destructive Auto-Repair** (`POST /api/gis/polygons/auto-resolve-collisions`), **Zero-Dose Weighted Optimal Outreach Placement** (`POST /api/gis/outreach/optimize`), **Offline Seasonal Travel-Time & Cut-Off Modeling** (`POST /api/gis/accessibility/seasonal`), **PostGIS MVT Vector Tiles** (`GET /api/gis/tiles/:layer/:z/:x/:y.mvt`), and a **District Offline Map Tile Pre-Downloader** in the new `/gis-intelligence` workspace.
  - Optimized GIS responsiveness with bounding-box pre-filters, `ST_SimplifyPreserveTopology`, private cache headers, `useDeferredValue`, and offline village hydration caps.
- **WHO Global Public Health Standards (`/global-standards`):**
  - Added **AEFI Pharmacovigilance** (reporting, seriousness, National Committee causality, VigiFlow JSON export), **WHO EVM E2 Cold Chain Temperature & RTM IoT Excursion Logging** (`2–8°C` alerts + VVM 3–4 / expired-batch blocking on stock issue/transfer), **WHO DQA Verification Factor**, live `stock_transactions` forecasting, and **PostgreSQL-backed SIA Readiness & WHO LQAS/RCA** (`migrations/0026_global_standards_aefi_evm_dqa.sql` & `0027`).
  - Implemented **DHIS2 Tracker** (`POST /api/tracker`) and HL7 FHIR R4 `AdverseEvent` / `MeasureReport` builders.
- **Enterprise Security, Offline Sync, i18n & HA:**
  - Closed multi-tenant & public PHI gaps (`vaxcard*`, `passwordAuth`, `tenantResolver`, `remoteSensingService`, WebSocket `realtime`, `/api/sync/*`, `/uploads/research/*`, `surveillance`, `gisPolygons`, `stock`, `entity-history`).
  - Fixed CHW field sync and unified Service Worker ↔ IndexedDB outbox lease & `{ mutations }` protocol.
  - Added 6-language i18n (`en`, `fr`, `pt`, `es`, `sw`, `ar` with RTL), WCAG 2.1 AA fixes, structured JSON logging with PII redaction, `/healthz`, `/readyz`, `/metrics`, graceful shutdown, Redis Pub/Sub WebSocket scaling, and production `Dockerfile`.

### Upgrade notes (v1.9.4 → v2.0.0)

1. Apply strictly additive migrations `migrations/0026_global_standards_aefi_evm_dqa.sql` and `migrations/0027_gis_intelligence_and_sia_persistence.sql` (no destructive changes).
2. If using authenticated CARTO basemaps, set `VITE_CARTO_API_KEY=<your-key>` in `.env` prior to `npm run build` (never commit keys to source).
3. Run `npm run build`, restart PM2, and verify `GET /healthz` and `GET /readyz`.

---

## Release v1.9.4 (2026-09-14)

### Highlights

- **DHIS2 country connector hardening:** added tenant-specific root OU, data set, facility-level and authentication configuration; read-only connection testing; compatible facility UID mapping; URL normalization; and fail-closed production imports/exports. Individual-level Tracker remains outside the supported scope.

- **End-to-end planning assurance:** routine and campaign microplans now connect to Plan Health, action ownership, evidence records, field-readiness review, approvals, version history, and printable outputs.
- **Campaign operations:** added readiness assessment, summary sheets, target quotas, RED-aligned planning, and a real-time campaign dashboard.
- **Surveillance and risk:** added VPD case/laboratory workflows and configurable assessment methodologies with district input, mapped results, vulnerability review, and linked actions.
- **Field and logistics expansion:** added or expanded cold-chain inventory, catalogue management, CHW field workspace, field teams, stock, client outcomes, and reconciliation for unmapped vaccine codes.
- **Offline resilience:** added offline sign-in support after online provisioning, push-before-pull batch synchronization, forced retry, stuck-item counts, conflict review, warning events, and tenant-switch cache protection.
- **Governance:** expanded roles and permission delegation, geographic fail-closed scoping, planning evidence history, temporal views, supervision template versioning, and audit coverage.

### Upgrade notes

1. Back up the database and verify the restore procedure.
2. Apply the normal numbered migrations and the additive planning/RED migrations using the approved safe migration workflow.
3. Confirm the production schema contains the stock, microplan approval, client/logbook, planning action, and planning evidence columns required by this release.
4. Build the application, run TypeScript and automated tests, and validate login, tenant scope, one routine plan, one campaign plan, one offline replay, and one report before reopening field access.
5. Review tenant module settings because newly available modules default to enabled unless explicitly disabled.

### Documentation

The canonical current-state references are [Platform reference](./PLATFORM_REFERENCE.md), [End-user guide](./USER_GUIDE.md), [Developer guide](./DEVELOPER_GUIDE.md), and [Offline operation and synchronization](./OFFLINE_AND_SYNC.md).

---

## Release v1.9.2 (2026-08-07)

### Highlights
- **Strict Smart Location Cascade Filter**:
  - Enforced strict parent-child dependencies across location selectors (**Province** → **District** → **Health Facility**).
  - Downstream selectors (District/Facility) remain disabled until parent selection is made.
  - Dropdown options strictly display only direct children belonging to the active parent selection.
  - Clearing a parent selection immediately clears and locks downstream child selectors.

### Components Updated
- `GeoCascadeFilter.tsx`: Enhanced `filteredDistricts` and `filteredFacilities` logic with dual `id` and `name` parent resolution.
- `ComparativeScorecardTable.tsx`: Enabled `strictCascade={true}` and location cascade state filtering.

---

## Release v1.9.0 (2026-08-07)

### Highlights
- **Supportive Supervision Scorecards & Comparative Matrix**:
  - Implemented `SupervisionScorecard.tsx` executive facility view with traffic light score indicator, KPI metrics, section breakdown, supervisor findings, and printable corrective action plans.
  - Implemented `ComparativeScorecardTable.tsx` comparative quality matrix for Province, District, and Health Facility scope comparison.
  - Integrated global WHO/UNICEF Traffic Light Risk Classification standard:
    - 🔴 **High Risk (0% – 49.9%)**
    - 🟠 **Medium Risk (50.0% – 79.9%)**
    - 🟢 **Low Risk (80.0% – 100.0%)**
- **Supportive Supervision Checklists**:
  - Created 35-question short supportive supervision template (5 questions x 7 sections).
  - Maintained full 70-question national template.

---

## Release v1.5.0 (2026-07-21)

### Highlights
- **Enterprise Entity History & Audit Versioning**:
  - Point-in-time state resolution as of any specified calendar date.
  - Snapshot freezing for reporting continuity.
