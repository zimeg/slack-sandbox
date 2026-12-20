import { neon } from "@neondatabase/serverless";
import { logger } from "../logger.js";

/**
 * Get a SQL query function connected to the database.
 * @returns {ReturnType<typeof neon>}
 */
function getSQL() {
  return neon(process.env.POSTGRES_URL);
}

/**
 * @typedef {Object} Database
 * @property {Function} load - Initialize database tables
 * @property {Function} query - Run a raw SQL query
 * @property {Function} getMessageCount - Get total message count
 * @property {Function} getMessageCountBySource - Get message counts by source
 * @property {Function} incrementMessageCount - Increment message counter
 * @property {Function} getBalance - Get stamp balance for team/enterprise
 * @property {Function} grantMonthlyStamps - Grant this month's stamp allowance
 * @property {Function} getUsageCount - Get this month's stamps sent
 * @property {Function} deductStamp - Deduct a stamp and log delivery usage
 * @property {Function} grantBonusStamp - Grant a bonus stamp
 * @property {Function} logRetryUsage - Log a retry attempt without deducting
 * @property {Function} saveFeedback - Save delivery feedback
 * @property {Function} updateFeedbackDetails - Update feedback details and options
 */

/**
 * Initialize database tables, dropping existing ones first in dev.
 */
async function load() {
  const sql = getSQL();

  // Drop all tables for fresh schema in local development only
  if (!process.env.VERCEL_ENV) {
    await sql`DROP TABLE IF EXISTS stamps CASCADE`;
    await sql`DROP TABLE IF EXISTS installations CASCADE`;
    await sql`DROP TABLE IF EXISTS logins CASCADE`;
    await sql`DROP TABLE IF EXISTS deliveries CASCADE`;
    await sql`DROP TABLE IF EXISTS feedback CASCADE`;
    logger.info("Dropped existing tables");
  }

  await sql`
    CREATE TABLE IF NOT EXISTS deliveries (
      id SERIAL PRIMARY KEY,
      source VARCHAR(20) DEFAULT 'web',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )
  `;
  logger.info("Table 'deliveries' ready");

  await sql`
    CREATE TABLE IF NOT EXISTS logins (
      state VARCHAR(255) PRIMARY KEY,
      options JSONB,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )
  `;
  logger.info("Table 'logins' ready");

  await sql`
    CREATE TABLE IF NOT EXISTS installations (
      id SERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ,
      deleted_at TIMESTAMPTZ,
      team_id VARCHAR(20),
      team_name VARCHAR(255),
      enterprise_id VARCHAR(20),
      enterprise_name VARCHAR(255),
      user_id VARCHAR(20) NOT NULL,
      user_token VARCHAR(255),
      user_scopes TEXT[],
      token_type VARCHAR(20),
      is_enterprise_install BOOLEAN NOT NULL,
      app_id VARCHAR(20) NOT NULL,
      auth_version VARCHAR(10) NOT NULL,
      bot_scopes TEXT[],
      bot_token VARCHAR(255),
      bot_user_id VARCHAR(20),
      bot_id VARCHAR(20),
      rules JSONB NOT NULL DEFAULT '[]'::jsonb
    )
  `;
  if (process.env.VERCEL_ENV) {
    await sql`ALTER TABLE installations ADD COLUMN IF NOT EXISTS rules JSONB NOT NULL DEFAULT '[]'::jsonb`;
  }
  logger.info("Table 'installations' ready");

  await sql`
    CREATE TABLE IF NOT EXISTS stamps (
      id SERIAL PRIMARY KEY,
      team_id VARCHAR(20),
      enterprise_id VARCHAR(20),
      user_id VARCHAR(20),
      type VARCHAR(20) NOT NULL,
      amount INTEGER NOT NULL,
      input_tokens INTEGER,
      output_tokens INTEGER,
      total_tokens INTEGER,
      model VARCHAR(50),
      reference_id VARCHAR(255),
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS forwarded_destination ON stamps(team_id, reference_id)
    WHERE type = 'forwarded'
  `;
  await sql`
    CREATE UNIQUE INDEX IF NOT EXISTS forwarded_unattended ON stamps(team_id, split_part(reference_id, ':', 1))
    WHERE type = 'forwarded' AND user_id IS NULL
  `;
  logger.info("Table 'stamps' ready");

  await sql`
    CREATE TABLE IF NOT EXISTS feedback (
      id SERIAL PRIMARY KEY,
      team_id VARCHAR(20),
      enterprise_id VARCHAR(20),
      user_id VARCHAR(20) NOT NULL,
      file_id VARCHAR(20) NOT NULL,
      rating VARCHAR(10) NOT NULL,
      details TEXT,
      resend BOOLEAN DEFAULT FALSE,
      consent_to_review BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )
  `;
  logger.info("Table 'feedback' ready");
}

/**
 * Run a raw SQL query.
 * @param {TemplateStringsArray} strings
 * @param {...any} values
 */
async function query(strings, ...values) {
  const sql = getSQL();
  return sql(strings, ...values);
}

/**
 * Get total message count.
 * @returns {Promise<number>}
 */
async function getMessageCount() {
  const sql = getSQL();
  const result = await sql`SELECT COUNT(*) as count FROM deliveries`;
  return parseInt(result[0]?.count ?? "0", 10);
}

/**
 * Get message counts by source.
 * @returns {Promise<{total: number, web: number, slack: number}>}
 */
async function getMessageCountBySource() {
  const sql = getSQL();
  const result = await sql`
    SELECT
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE source = 'web') as web,
      COUNT(*) FILTER (WHERE source = 'slack') as slack
    FROM deliveries
  `;
  const row = result[0];
  return {
    total: parseInt(row?.total ?? "0", 10),
    web: parseInt(row?.web ?? "0", 10),
    slack: parseInt(row?.slack ?? "0", 10),
  };
}

/**
 * Increment message counter.
 * @param {string} [source='web'] - Source of the message ('web' or 'slack')
 * @returns {Promise<number>}
 */
async function incrementMessageCount(source = "web") {
  const sql = getSQL();
  await sql`INSERT INTO deliveries (source) VALUES (${source})`;
  return getMessageCount();
}

/**
 * Get this UTC calendar month's stamp balance for a team or enterprise.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 * @returns {Promise<number>}
 */
async function getBalance({ teamId, enterpriseId }) {
  const sql = getSQL();
  await grantMonthlyStamps({ teamId, enterpriseId });
  const result = enterpriseId
    ? await sql`SELECT COALESCE(SUM(amount), 0) as balance FROM stamps WHERE enterprise_id = ${enterpriseId} AND type IN ('monthly', 'usage', 'bonus') AND created_at >= date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`
    : await sql`SELECT COALESCE(SUM(amount), 0) as balance FROM stamps WHERE team_id = ${teamId} AND enterprise_id IS NULL AND type IN ('monthly', 'usage', 'bonus') AND created_at >= date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;
  return parseInt(result[0]?.balance ?? "0", 10);
}

/**
 * Grant a 1,000-stamp allowance once for the current UTC calendar month.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 */
async function grantMonthlyStamps({ teamId, enterpriseId }) {
  const sql = getSQL();
  await sql`
    INSERT INTO stamps (team_id, enterprise_id, type, amount)
    SELECT ${teamId}, ${enterpriseId ?? null}, 'monthly', 1000
    WHERE NOT EXISTS (
      SELECT 1 FROM stamps
      WHERE (enterprise_id = ${enterpriseId} OR (team_id = ${teamId} AND enterprise_id IS NULL))
        AND type = 'monthly'
        AND created_at >= date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    )
  `;
}

/**
 * Get usage count for a team or enterprise.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 * @returns {Promise<number>}
 */
async function getUsageCount({ teamId, enterpriseId }) {
  const sql = getSQL();
  const result = enterpriseId
    ? await sql`SELECT COUNT(*) as count FROM stamps WHERE enterprise_id = ${enterpriseId} AND type = 'usage'`
    : await sql`SELECT COUNT(*) as count FROM stamps WHERE team_id = ${teamId} AND enterprise_id IS NULL AND type = 'usage'`;
  return parseInt(result[0]?.count ?? "0", 10);
}

/**
 * Deduct a stamp after an email is delivered.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 * @param {string} [params.userId]
 * @param {string} params.model
 * @param {number} params.inputTokens
 * @param {number} params.outputTokens
 * @param {number} params.totalTokens
 * @param {string} params.referenceId
 */
async function deductStamp({
  teamId,
  enterpriseId,
  userId,
  model,
  inputTokens,
  outputTokens,
  totalTokens,
  referenceId,
}) {
  const sql = getSQL();
  await sql`
    INSERT INTO stamps (team_id, enterprise_id, user_id, type, amount, input_tokens, output_tokens, total_tokens, model, reference_id)
    VALUES (${teamId}, ${enterpriseId ?? null}, ${userId ?? null}, 'usage', -1, ${inputTokens}, ${outputTokens}, ${totalTokens}, ${model}, ${referenceId})
  `;
}

/**
 * Log a retry attempt without deducting a stamp.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 * @param {string} [params.userId]
 * @param {string} params.model
 * @param {number} params.inputTokens
 * @param {number} params.outputTokens
 * @param {number} params.totalTokens
 * @param {string} params.referenceId
 */
async function logRetryUsage({
  teamId,
  enterpriseId,
  userId,
  model,
  inputTokens,
  outputTokens,
  totalTokens,
  referenceId,
}) {
  const sql = getSQL();
  await sql`
    INSERT INTO stamps (team_id, enterprise_id, user_id, type, amount, input_tokens, output_tokens, total_tokens, model, reference_id)
    VALUES (${teamId}, ${enterpriseId ?? null}, ${userId ?? null}, 'resend', 0, ${inputTokens}, ${outputTokens}, ${totalTokens}, ${model}, ${referenceId})
  `;
}

/**
 * Grant a bonus stamp.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 * @param {string} [params.userId]
 * @returns {Promise<number>} new balance
 */
async function grantBonusStamp({ teamId, enterpriseId, userId }) {
  const sql = getSQL();
  await sql`
    INSERT INTO stamps (team_id, enterprise_id, user_id, type, amount)
    VALUES (${teamId}, ${enterpriseId ?? null}, ${userId ?? null}, 'bonus', 1)
  `;
  return getBalance({ teamId, enterpriseId });
}

/**
 * Save delivery feedback.
 * @param {Object} params
 * @param {string} [params.teamId]
 * @param {string} [params.enterpriseId]
 * @param {string} params.userId
 * @param {string} params.fileId
 * @param {string} params.rating
 * @param {string} [params.details]
 */
async function saveFeedback({
  teamId,
  enterpriseId,
  userId,
  fileId,
  rating,
  details,
}) {
  const sql = getSQL();
  const result = await sql`
    INSERT INTO feedback (team_id, enterprise_id, user_id, file_id, rating, details)
    VALUES (${teamId}, ${enterpriseId ?? null}, ${userId}, ${fileId}, ${rating}, ${details ?? null})
    RETURNING id
  `;
  return result[0]?.id;
}

/**
 * Update feedback details and options.
 * @param {number} id
 * @param {Object} fields
 * @param {?string} fields.details
 * @param {boolean} fields.resend
 * @param {boolean} fields.consentToReview
 */
async function updateFeedbackDetails(id, { details, resend, consentToReview }) {
  const sql = getSQL();
  await sql`
    UPDATE feedback
    SET details = ${details},
        resend = ${resend ?? false},
        consent_to_review = ${consentToReview ?? false}
    WHERE id = ${id}
  `;
}

/** @type {Database} */
export const db = {
  deductStamp,
  getMessageCount,
  getMessageCountBySource,
  getBalance,
  getUsageCount,
  grantBonusStamp,
  grantMonthlyStamps,
  incrementMessageCount,
  logRetryUsage,
  load,
  query,
  saveFeedback,
  updateFeedbackDetails,
};
