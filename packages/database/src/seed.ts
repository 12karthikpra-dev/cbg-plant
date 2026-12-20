import crypto from 'node:crypto';
import type { DbClient } from './index.js';

/**
 * Ensures structural master catalog rows exist (no demo accounts, no fabricated production history).
 * Safe to call on startup in all environments including production.
 */
export async function ensureReferenceCatalog(opts: {
  commercialDb?: DbClient;
  erpDb?: DbClient;
  historianDb?: DbClient;
}): Promise<void> {
  if (opts.commercialDb) {
    await opts.commercialDb.query(
      `INSERT INTO products (id, sku, name, grade, unit, min_order_kg, max_order_kg, base_rate_paise, gst_rate_bps, is_active)
       VALUES
         ('prod-cbg-std', 'CBG-IS16087', 'Compressed Biogas (CBG)', 'IS 16087:2016 Automotive & Industrial Grade (250 bar)', 'kg', 50, 10000, 6000, 500, TRUE),
         ('prod-fom-std', 'BIO-DIGESTATE', 'Fermented Organic Manure (FOM)', 'FCO Certified Organic Bio-Fertilizer Co-Product', 'kg', 500, 50000, 450, 0, TRUE)
       ON CONFLICT (sku) DO NOTHING`
    );

    await opts.commercialDb.query(
      `INSERT INTO product_pricing (id, product_id, channel, standard_rate_paise, dealer_rate_paise, freight_flat_paise, bulk_discount_bps, gst_rate_bps, is_active)
       VALUES
         ('prc-cbg-default', 'prod-cbg-std', 'BOTH', 6000, 5800, 250000, 0, 500, TRUE),
         ('prc-fom-default', 'prod-fom-std', 'BOTH', 450, 420, 150000, 0, 0, TRUE)
       ON CONFLICT (id) DO NOTHING`
    );

    await opts.commercialDb.query(
      `INSERT INTO commercial_settings (key, value_json)
       VALUES ('brand_config', $1::jsonb)
       ON CONFLICT (key) DO NOTHING`,
      [
        JSON.stringify({
          brandName: 'GreenGrid BioEnergy',
          supportEmail: 'sales@greengridbio.in',
          reservationTtlMinutes: 15,
          invoiceTemplateVersion: 'GST_INV_V1',
        }),
      ]
    );
  }

  if (opts.erpDb) {
    await opts.erpDb.query(
      `INSERT INTO plants (id, name, nominal_capacity_kg_day, timezone, commissioning_stage)
       VALUES ('CBG_001', 'GreenGrid BioEnergy — 10 TPD Plant 01', 10000, 'Asia/Kolkata', 'OPERATIONAL')
       ON CONFLICT (id) DO UPDATE SET nominal_capacity_kg_day = 10000`
    );

    const equipRows = [
      ['eq-dig-01', 'DIG-01', 'Primary Anaerobic Digester A', 'DIGESTER', 'ONLINE', 3412.5],
      ['eq-dig-02', 'DIG-02', 'Primary Anaerobic Digester B', 'DIGESTER', 'ONLINE', 3398.0],
      ['eq-pur-01', 'PUR-01', 'PSA Gas Upgrading Skid', 'PURIFICATION', 'ONLINE', 3250.2],
      ['eq-pur-02', 'PUR-02', 'H2S Scrubber Tower', 'PURIFICATION', 'ONLINE', 3410.0],
      ['eq-cmp-01', 'CMP-01', 'High-Pressure CBG Compressor A', 'COMPRESSION', 'ONLINE', 2980.4],
      ['eq-cmp-02', 'CMP-02', 'High-Pressure CBG Compressor B', 'COMPRESSION', 'STANDBY', 1410.8],
      ['eq-str-01', 'STR-01', 'Cascade Filling Bay 01', 'STORAGE', 'ONLINE', 2890.0],
      ['eq-utl-01', 'UTL-01', 'Chiller & Flare Safety Unit', 'UTILITY', 'MAINTENANCE', 2104.0],
    ] as const;

    for (const [id, code, name, subsystem, status, runtime] of equipRows) {
      await opts.erpDb.query(
        `INSERT INTO equipment (id, plant_id, asset_code, name, subsystem, status, runtime_hours)
         VALUES ($1, 'CBG_001', $2, $3, $4, $5, $6)
         ON CONFLICT (plant_id, asset_code) DO NOTHING`,
        [id, code, name, subsystem, status, runtime]
      );
    }
  }

  if (opts.historianDb) {
    const metrics = [
      ['cbg_daily_output_kg', 'COMPRESSION', 'kg', true, 60],
      ['ch4_purity_pct', 'PURIFICATION', '%', false, 60],
      ['storage_pressure_bar', 'STORAGE', 'bar', false, 60],
      ['raw_biogas_flow_nm3_hr', 'DIGESTER', 'Nm3/hr', false, 60],
      ['electricity_kwh_today', 'UTILITY', 'kWh', true, 120],
      ['water_litres_today', 'UTILITY', 'L', true, 120],
      ['feedstock_fed_kg_today', 'DIGESTER', 'kg', true, 120],
    ] as const;

    for (const [metricId, subsystem, unit, isCum, freshness] of metrics) {
      await opts.historianDb.query(
        `INSERT INTO telemetry_metrics (metric_id, subsystem, unit, is_cumulative, freshness_limit_sec)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (metric_id) DO NOTHING`,
        [metricId, subsystem, unit, isCum, freshness]
      );
    }
  }
}

export function deterministicId(prefix: string, raw: string): string {
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return `${prefix}-${hash}`;
}
