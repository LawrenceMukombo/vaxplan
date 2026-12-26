# VaxPlan

> **Proprietary and confidential.** VaxPlan is proprietary software owned by Vumbi2018. See [LICENSE](./LICENSE) for the applicable terms.

VaxPlan is a multi-tenant, offline-capable immunization planning and field-operations platform. It combines routine and campaign microplanning, GIS catchment intelligence, session execution, client vaccination records, vaccine and cold-chain logistics, supportive supervision, surveillance, risk assessment, reporting, and governance in one application.

The application currently reports version **2.3.0** in `package.json`. The source code, not screenshots or historical stakeholder material, is the authority for current behavior.

## Current capabilities

- **Public National, Provincial & District Rollout Plan & Budget Calculator (`/rollout-calculator`):** Accessible publicly without login (and inside the authenticated workspace), configurable across District, Provincial, and National tiers with editable hardware CAPEX, recurring connectivity OPEX, training/M&E budgets, FX conversion, WHO MLM Module 13 phased rollout milestones, and downloadable formula-driven Excel (`.xlsx`), CSV, and printable PDF exports.
- **Full-Fledged WHO DQA / RDQA / CB-DQR & LQAS / RCM Suites (`/dqa`, `/lqas`):** Configurable Single-Site & Multi-Site/Multi-Level DQA (Verification Factors, Commodity Cross-Checks `d/(a+b-c)`, 3-Month Consistency, 6 MEASURE / 8 WHO CB-DQR System Assessment domains with Spider Radar & Heat Map, WHO Module 2 Discrete Desk Review outlier & internal consistency checks, Two-Stage PPS Cluster Sampling, and Improvement Action Plans) plus Single-Lot & Multi-Lot LQAS/RCM (official `LQAS SOP 2022` `n=12–30` decision-rule table, WHO SIA 60-child `6×10` LQAS, 20-HH RCM, population-weighted 95% CIs, QC flags, and prioritized mop-up queues).
- **Zero-Dose & Missed Communities Intelligence (`/indicators/zero-dose`, `/missed-communities`):** Composite Vulnerability & Priority Index (0–100), WHO MLM Module 13 (§3.5.4) Hard-to-Reach population taxonomy filtering, automated micro-intervention recommendations, universal traffic-light attainment badges, and one-click outreach microplan & LQAS/RCM targeting.

- **GIS Spatial Intelligence & High-Performance Mapping:** PostGIS native `geometry` + `GiST` spatial indexes, 1-click Voronoi auto-catchments (`ST_VoronoiPolygons`), automatic PostGIS polygon collision detection & non-destructive repair (`ST_MakeValid` + `ST_Difference`), zero-dose weighted optimal outreach site placement, offline-capable multi-modal seasonal travel-time & rainy cut-off modeling, PostGIS `ST_AsMVT` vector tiles, district offline map tile pre-downloader, and environment-configured CARTO / OpenStreetMap basemaps.
- **WHO Global Public Health Standards (`/global-standards`, `/aefi`, `/cold-chain/temperatures`, `/dqa`):** AEFI pharmacovigilance reporting, National Committee causality workflow, and VigiFlow JSON export; WHO EVM E2 cold-chain temperature & RTM IoT excursion logging (`2–8°C` heat/freeze alarms) plus VVM Stage 3–4 and expired-batch issue/transfer blocking; live PostgreSQL stock-balance forecasting; WHO DQA Verification Factor & Accuracy Ratio audits; and persisted SIA readiness + WHO LQAS/RCA lot pass/fail scoring.
- **Digital Health Interoperability:** Outbound HL7 FHIR R4 transaction bundles (`Patient`, `Immunization`, `Encounter`, `Location`, `Practitioner`) plus `AdverseEvent` and `MeasureReport` builders, and DHIS2 Aggregate + DHIS2 Tracker (`/api/tracker`) synchronization.
- **Routine & Campaign Microplanning:** Routine and SIA microplans, printable plans, approvals, version history, readiness checks, action registers, evidence records, campaign summary sheets, target quotas, and real-time campaign dashboard.
- **Field & Clinical Operations:** Session planning, multi-day field plans, execution history, client logbook, defaulters, dropout indicators, stock ledger, vaccine calculator, budget and mobilization workspaces, supportive supervision scorecards, PCE, house-to-house tools, VPD surveillance with UCE alerts, and WHO Measles Risk Assessment.
- **Enterprise Security, Multi-Tenancy, i18n & Observability:** Fail-closed tenant isolation, RBAC & geographic scoping across REST, offline sync, and WebSockets (with optional Redis Pub/Sub fan-out), structured JSON logging with PII/PHI redaction, `X-Request-Id` correlation IDs, `/healthz`, `/readyz`, and Prometheus `/metrics` probes, graceful shutdown, 6-language i18n (`en`, `fr`, `pt`, `es`, `sw`, `ar` with automatic RTL), and WCAG 2.1 AA accessibility enhancements.
- **Offline-First & Multi-Platform Packaging:** PBKDF2 offline auth, Dexie/IndexedDB 23-table replica, unified Service Worker + page outbox lease & conflict resolution, Web/PWA, Android/Capacitor, Windows/Electron, and production multi-stage `Dockerfile`.

## Technology

- React 18, TypeScript, Vite, TanStack Query, Tailwind CSS, Radix UI, Leaflet and MapLibre.
- Node.js and Express, PostgreSQL/PostGIS, Drizzle ORM, Redis/BullMQ where configured.
- Vitest for automated tests; Capacitor for Android; Electron Forge for Windows.

## Local development

Requirements: Node.js 20 or newer and PostgreSQL with PostGIS. Redis is optional for deployments that enable queued messaging or background work.

1. Copy `.env.production.example` to a local environment file and supply at least `DATABASE_URL` and `SESSION_SECRET`. Never commit credentials.
2. Install dependencies with `npm ci`.
3. Apply the approved database migration procedure for the target environment. For existing databases, prefer `npm run db:safe-update`; do not assume `db:push` is safe for production data.
4. Start the development server with `npm run dev` and open `http://localhost:5000` unless `PORT` overrides it.

Useful commands:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the TypeScript development server |
| `npm run check` | Run TypeScript validation |
| `npm test` | Run the Vitest suite |
| `npm run build` | Create the production web/server bundle |
| `npm run docs:site` | Build the documentation site |
| `npm run docs:pdf` | Build the user-guide PDF |
| `npm run build:android` | Build and synchronize the Android project |
| `npm run build:windows` | Build the Windows desktop package |

`npm start` is production-oriented and runs the bundled bootstrap before starting `dist/index.cjs`. Use it only after `npm run build` and with a production-ready environment.

## Documentation

Start with the [documentation index](./docs/README.md). The canonical references are:

- [Platform reference](./docs/PLATFORM_REFERENCE.md) — modules, routes, roles, status models, and source-of-truth rules.
- [User guide](./docs/USER_GUIDE.md) — task-focused workflows for field, district, provincial, national, and platform users.
- [Developer guide](./docs/DEVELOPER_GUIDE.md) — repository structure, architecture, validation, migrations, and documentation maintenance.
- [Offline and synchronization guide](./docs/OFFLINE_AND_SYNC.md) — local data behavior, queued writes, retries, conflicts, and recovery.
- [Safe deployment guide](./docs/deployment/vaxplan-safe-deployment-guide.md) — production deployment and data-safety controls.
- [Release notes](./docs/releases.md) and [changelog](./CHANGELOG.md) — user-facing and repository release history.

Historical Word manuals and stakeholder documents remain in the repository as publication artifacts. They are not the canonical reference for current application behavior unless regenerated from the current Markdown sources.
