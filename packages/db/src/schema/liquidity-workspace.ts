import {
  doublePrecision,
  integer,
  pgTable,
  text,
} from "drizzle-orm/pg-core";

/** Funding options in the Liquidity Manager approval queue. */
export const liquidityFundingOptions = pgTable("liquidity_funding_options", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  facility: text("facility").notNull(),
  kind: text("kind").notNull(),
  sourceAccount: text("source_account").notNull(),
  targetAccount: text("target_account").notNull(),
  amount: doublePrecision("amount").notNull(),
  currency: text("currency").notNull(),
  costBps: doublePrecision("cost_bps").notNull(),
  cutoffUtc: text("cutoff_utc").notNull(),
  rationale: text("rationale").notNull(),
  requestedBy: text("requested_by").notNull(),
  status: text("status").notNull(),
});

/** Signed approval audit trail for funding decisions. */
export const liquidityFundingAudit = pgTable("liquidity_funding_audit", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  timestampUtc: text("timestamp_utc").notNull(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  fundingId: text("funding_id").notNull(),
  detail: text("detail").notNull(),
  hash: text("hash").notNull(),
});

/** BCBS 248 limit breaches acknowledged by the Liquidity Manager. */
export const liquidityBcbsBreaches = pgTable("liquidity_bcbs_breaches", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  metric: text("metric").notNull(),
  limit: text("limit_text").notNull(),
  actual: text("actual").notNull(),
  breachTimeUtc: text("breach_time_utc").notNull(),
  severity: text("severity").notNull(),
  owner: text("owner").notNull(),
  status: text("status").notNull(),
  note: text("note").notNull(),
});

/** BCBS 248 payment resubmissions tracked before cut-off. */
export const liquidityBcbsResubmissions = pgTable("liquidity_bcbs_resubmissions", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  paymentRef: text("payment_ref").notNull(),
  account: text("account").notNull(),
  amount: text("amount").notNull(),
  reason: text("reason").notNull(),
  flaggedAtUtc: text("flagged_at_utc").notNull(),
  resubmitByUtc: text("resubmit_by_utc").notNull(),
  status: text("status").notNull(),
});

/** Liquidity anomaly alerts and their acknowledgement state. */
export const liquidityAnomalies = pgTable("liquidity_anomalies", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  anomalyType: text("anomaly_type").notNull(),
  severity: text("severity").notNull(),
  account: text("account").notNull(),
  bank: text("bank").notNull(),
  currency: text("currency").notNull(),
  amount: doublePrecision("amount").notNull(),
  detectedAtUtc: text("detected_at_utc").notNull(),
  cutoffUtc: text("cutoff_utc").notNull(),
  minutesToCutoff: integer("minutes_to_cutoff").notNull(),
  observed: text("observed").notNull(),
  baseline: text("baseline").notNull(),
  deviation: text("deviation").notNull(),
  detail: text("detail").notNull(),
  recommendedAction: text("recommended_action").notNull(),
  status: text("status").notNull(),
});

/** BCBS 248 metrics displayed in the Liquidity Manager workspace. */
export const liquidityBcbsMetrics = pgTable("liquidity_bcbs_metrics", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  metric: text("metric").notNull(),
  definition: text("definition").notNull(),
  metricValue: text("metric_value").notNull(),
  limitText: text("limit_text").notNull(),
  utilizationPct: doublePrecision("utilization_pct"),
  status: text("status").notNull(),
  updatedUtc: text("updated_utc").notNull(),
});

/** Cash and position ladder rows for the Liquidity Manager workspace. */
export const liquidityPositionLadder = pgTable("liquidity_position_ladder", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  currency: text("currency").notNull(),
  bank: text("bank").notNull(),
  accountNumber: text("account_number").notNull(),
  accountType: text("account_type").notNull(),
  openingBalance: doublePrecision("opening_balance").notNull(),
  expectedBalance: doublePrecision("expected_balance").notNull(),
  actualBalance: doublePrecision("actual_balance").notNull(),
  liquidityBuffer: doublePrecision("liquidity_buffer").notNull(),
  usdEquivalent: doublePrecision("usd_equivalent").notNull(),
  overdraftLimit: doublePrecision("overdraft_limit").notNull(),
  cutoffRail: text("cutoff_rail").notNull(),
  cutoffUtc: text("cutoff_utc").notNull(),
  cutoffMinutesRemaining: integer("cutoff_minutes_remaining").notNull(),
  lastUpdatedUtc: text("last_updated_utc").notNull(),
});

/** Intraday forecast points used by the liquidity forecast and stress views. */
export const liquidityForecastPoints = pgTable("liquidity_forecast_points", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  timeLabel: text("time_label").notNull(),
  expected: doublePrecision("expected").notNull(),
  actual: doublePrecision("actual"),
  forecast: doublePrecision("forecast"),
  bandLow: doublePrecision("band_low"),
  bandHigh: doublePrecision("band_high"),
});

/** Stress scenario definitions shown on the liquidity forecast page. */
export const liquidityStressScenarios = pgTable("liquidity_stress_scenarios", {
  id: text("id").primaryKey(),
  sortOrder: integer("sort_order").default(0).notNull(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  shockUsdM: doublePrecision("shock_usd_m").notNull(),
  shockFromTime: text("shock_from_time").notNull(),
});
