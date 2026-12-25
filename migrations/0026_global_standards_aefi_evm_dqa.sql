-- Additive migration: WHO Global Standards modules (AEFI, Cold Chain Temperature/RTM IoT, WHO DQA)
-- Safe, idempotent, non-destructive (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS only).

CREATE TABLE IF NOT EXISTS aefi_reports (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  facility_id INTEGER NOT NULL REFERENCES facilities(id),
  client_id VARCHAR REFERENCES clients(id) ON DELETE SET NULL,
  vaccination_id VARCHAR REFERENCES client_vaccinations(id) ON DELETE SET NULL,
  vaccine_name VARCHAR(120) NOT NULL,
  batch_number VARCHAR(80),
  diluent_batch_number VARCHAR(80),
  vaccination_date TIMESTAMP,
  onset_date TIMESTAMP NOT NULL,
  reported_date TIMESTAMP NOT NULL DEFAULT NOW(),
  is_serious BOOLEAN NOT NULL DEFAULT FALSE,
  seriousness_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  reaction_code VARCHAR(64),
  reaction_description TEXT NOT NULL,
  outcome VARCHAR(40) NOT NULL DEFAULT 'recovering',
  investigation_status VARCHAR(40) NOT NULL DEFAULT 'reported',
  causality_classification VARCHAR(60) NOT NULL DEFAULT 'pending',
  causality_notes TEXT,
  causality_reviewed_by VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  causality_reviewed_at TIMESTAMP,
  reported_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aefi_tenant_facility ON aefi_reports (tenant_id, facility_id);
CREATE INDEX IF NOT EXISTS idx_aefi_serious_date ON aefi_reports (tenant_id, is_serious, reported_date);

CREATE TABLE IF NOT EXISTS cold_chain_temperature_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id VARCHAR NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES cold_chain_equipment(id) ON DELETE CASCADE,
  facility_id INTEGER NOT NULL REFERENCES facilities(id),
  recorded_at TIMESTAMP NOT NULL DEFAULT NOW(),
  temperature_c DECIMAL(5, 2) NOT NULL,
  reading_session VARCHAR(20) NOT NULL DEFAULT 'morning',
  source VARCHAR(40) NOT NULL DEFAULT 'manual',
  sensor_id VARCHAR(120),
  is_excursion BOOLEAN NOT NULL DEFAULT FALSE,
  excursion_type VARCHAR(20),
  corrective_action TEXT,
  recorded_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cc_temp_tenant_equip ON cold_chain_temperature_logs (tenant_id, equipment_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_cc_temp_excursion ON cold_chain_temperature_logs (tenant_id, is_excursion, recorded_at);

CREATE TABLE IF NOT EXISTS dqa_assessments (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  facility_id INTEGER NOT NULL REFERENCES facilities(id),
  assessment_period VARCHAR(20) NOT NULL,
  antigen VARCHAR(60) NOT NULL,
  recounted_register_doses INTEGER NOT NULL,
  facility_reported_doses INTEGER NOT NULL,
  district_dhis2_doses INTEGER,
  verification_factor DECIMAL(6, 4) NOT NULL,
  accuracy_ratio_percent DECIMAL(6, 2) NOT NULL,
  quality_index_score DECIMAL(5, 2),
  timeliness_percent DECIMAL(5, 2),
  completeness_percent DECIMAL(5, 2),
  findings TEXT,
  corrective_actions TEXT,
  assessed_by_user_id VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  assessed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dqa_tenant_facility ON dqa_assessments (tenant_id, facility_id, assessment_period);
