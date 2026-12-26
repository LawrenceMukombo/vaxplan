-- Additive migration 0027: PostGIS Native Geometry + GiST Spatial Indexes, Geolocation Metadata, and SIA Readiness / WHO LQAS Persistence
-- Safe, idempotent, non-destructive (ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS only).

-- 1. Geolocation accuracy metadata on facilities & villages
ALTER TABLE facilities ADD COLUMN IF NOT EXISTS coord_accuracy_m DECIMAL(8, 2);
ALTER TABLE facilities ADD COLUMN IF NOT EXISTS coord_source VARCHAR(30) DEFAULT 'unspecified';
ALTER TABLE villages ADD COLUMN IF NOT EXISTS coord_accuracy_m DECIMAL(8, 2);
ALTER TABLE villages ADD COLUMN IF NOT EXISTS coord_source VARCHAR(30) DEFAULT 'unspecified';

-- 2. Native PostGIS Point geometry columns + GiST spatial indexes (when PostGIS is installed)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
    EXECUTE 'ALTER TABLE facilities ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326)';
    EXECUTE 'ALTER TABLE villages ADD COLUMN IF NOT EXISTS geom geometry(Point, 4326)';

    -- Backfill existing valid coordinates without overwriting existing geom
    EXECUTE '
      UPDATE facilities
      SET geom = ST_SetSRID(ST_MakePoint(longitude::double precision, latitude::double precision), 4326)
      WHERE geom IS NULL
        AND latitude IS NOT NULL AND longitude IS NOT NULL
        AND latitude::double precision BETWEEN -90 AND 90
        AND longitude::double precision BETWEEN -180 AND 180
    ';

    EXECUTE '
      UPDATE villages
      SET geom = ST_SetSRID(ST_MakePoint(longitude::double precision, latitude::double precision), 4326)
      WHERE geom IS NULL
        AND latitude IS NOT NULL AND longitude IS NOT NULL
        AND latitude::double precision BETWEEN -90 AND 90
        AND longitude::double precision BETWEEN -180 AND 180
    ';

    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_facilities_geom_gist ON facilities USING GIST (geom)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_villages_geom_gist ON villages USING GIST (geom)';

    -- Sync trigger function so future lat/lng writes automatically keep geom current
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION vaxplan_sync_point_geom() RETURNS trigger AS $t$
      BEGIN
        IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL
           AND NEW.latitude::double precision BETWEEN -90 AND 90
           AND NEW.longitude::double precision BETWEEN -180 AND 180 THEN
          NEW.geom := ST_SetSRID(ST_MakePoint(NEW.longitude::double precision, NEW.latitude::double precision), 4326);
        END IF;
        RETURN NEW;
      END;
      $t$ LANGUAGE plpgsql;
    $fn$;

    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_facilities_sync_geom') THEN
      EXECUTE 'CREATE TRIGGER trg_facilities_sync_geom BEFORE INSERT OR UPDATE OF latitude, longitude ON facilities FOR EACH ROW EXECUTE FUNCTION vaxplan_sync_point_geom()';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_villages_sync_geom') THEN
      EXECUTE 'CREATE TRIGGER trg_villages_sync_geom BEFORE INSERT OR UPDATE OF latitude, longitude ON villages FOR EACH ROW EXECUTE FUNCTION vaxplan_sync_point_geom()';
    END IF;
  END IF;
END $$;

-- 3. SIA Campaign Readiness Assessments (PostgreSQL persistence)
CREATE TABLE IF NOT EXISTS sia_readiness_assessments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL,
  campaign_name VARCHAR(200) NOT NULL,
  target_antigen VARCHAR(80) NOT NULL,
  campaign_start_date TIMESTAMP,
  week_before_campaign INTEGER NOT NULL DEFAULT 4,
  overall_score_percent DECIMAL(5, 2) NOT NULL DEFAULT 0,
  readiness_status VARCHAR(30) NOT NULL DEFAULT 'in_progress',
  checklist_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
  bottlenecks TEXT,
  corrective_actions TEXT,
  assessed_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  assessed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sia_readiness_tenant_district ON sia_readiness_assessments (tenant_id, district_id, assessed_at);

-- 4. WHO LQAS (Lot Quality Assurance Sampling) & RCA (Rapid Convenience Assessment)
CREATE TABLE IF NOT EXISTS sia_lqas_lots (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL,
  campaign_name VARCHAR(200) NOT NULL,
  lot_name VARCHAR(160) NOT NULL,
  assessment_type VARCHAR(20) NOT NULL DEFAULT 'lqas',
  clusters_sampled INTEGER NOT NULL DEFAULT 6,
  children_sampled INTEGER NOT NULL DEFAULT 60,
  children_vaccinated INTEGER NOT NULL DEFAULT 0,
  children_unvaccinated INTEGER NOT NULL DEFAULT 0,
  decision_threshold_max_unvaccinated INTEGER NOT NULL DEFAULT 3,
  pass_status VARCHAR(30) NOT NULL DEFAULT 'pass',
  mop_up_required BOOLEAN NOT NULL DEFAULT FALSE,
  coverage_percent DECIMAL(5, 2) NOT NULL DEFAULT 0,
  top_missed_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  supervisor_notes TEXT,
  assessed_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  assessed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sia_lqas_tenant_district ON sia_lqas_lots (tenant_id, district_id, assessed_at);
