-- ────────────────────────────────────────────────────────────────────────────
-- analytics schema — the read-only reporting surface consumed by Looker Studio.
--
-- Everything here is a VIEW over the app's own tables: nothing is duplicated,
-- so the dashboards are always live. Columns are snake_case (Looker Studio
-- quotes nothing, and mixed-case Prisma columns like "createdAt" are painful to
-- reference in its custom-query box) and every rate is a 0–1 ratio so Looker's
-- "Percent" number format renders it correctly.
--
-- Access: a view runs with its OWNER's privileges, so the Looker role is granted
-- SELECT on these views ONLY and never on the underlying tables — it cannot read
-- `account`, `session`, oauth tokens, or message bodies even if it tries.
-- See docs/looker-studio.md for the role + connector setup.
-- ────────────────────────────────────────────────────────────────────────────

CREATE SCHEMA IF NOT EXISTS analytics;

-- ── Per-campaign event rollup, shared by several views ─────────────────────
CREATE OR REPLACE VIEW analytics.campaign_event_totals AS
SELECT
  e."campaignId"                                                      AS campaign_id,
  COUNT(*) FILTER (WHERE e.type = 'SENT')                             AS sends,
  COUNT(*) FILTER (WHERE e.type = 'OPEN')                             AS opens,
  COUNT(*) FILTER (WHERE e.type = 'CLICK')                            AS clicks,
  COUNT(*) FILTER (WHERE e.type = 'REPLY')                            AS replies,
  COUNT(*) FILTER (WHERE e.type = 'BOUNCE')                           AS bounces,
  COUNT(*) FILTER (WHERE e.type = 'UNSUBSCRIBE')                      AS unsubscribes,
  COUNT(*) FILTER (WHERE e.type = 'FAILED')                           AS failures,
  -- Unique-contact variants: the rates the product reports are per PERSON, not
  -- per event (one recipient opening five times is still one opener).
  COUNT(DISTINCT e."contactId") FILTER (WHERE e.type = 'SENT')        AS contacts_sent,
  COUNT(DISTINCT e."contactId") FILTER (WHERE e.type = 'OPEN')        AS contacts_opened,
  COUNT(DISTINCT e."contactId") FILTER (WHERE e.type = 'CLICK')       AS contacts_clicked,
  COUNT(DISTINCT e."contactId") FILTER (WHERE e.type = 'REPLY')       AS contacts_replied,
  MIN(e."createdAt") FILTER (WHERE e.type = 'SENT')                   AS first_send_at,
  MAX(e."createdAt") FILTER (WHERE e.type = 'SENT')                   AS last_send_at,
  MAX(e."createdAt")                                                  AS last_event_at
FROM "Event" e
GROUP BY e."campaignId";

-- ── Per-campaign contact rollup ────────────────────────────────────────────
CREATE OR REPLACE VIEW analytics.campaign_contact_totals AS
SELECT
  c."campaignId"                                          AS campaign_id,
  COUNT(*)                                                AS contacts,
  COUNT(*) FILTER (WHERE c.status = 'QUEUED')             AS contacts_queued,
  COUNT(*) FILTER (WHERE c.status = 'COMPLETED')          AS contacts_completed,
  COUNT(*) FILTER (WHERE c.status = 'BOUNCED')            AS contacts_bounced,
  COUNT(*) FILTER (WHERE c.status = 'UNSUBSCRIBED')       AS contacts_unsubscribed,
  COUNT(*) FILTER (WHERE c.status = 'FAILED')             AS contacts_failed
FROM "Contact" c
GROUP BY c."campaignId";

-- ── Campaigns ──────────────────────────────────────────────────────────────
-- The main fact table. One row per campaign, already joined to its org and its
-- sending owner, so "campaigns by user" needs no blending in Looker.
CREATE OR REPLACE VIEW analytics.campaigns AS
SELECT
  c.id                                    AS campaign_id,
  c.name                                  AS campaign_name,
  c.status::text                          AS status,
  c."organizationId"                      AS organization_id,
  o.name                                  AS organization_name,
  c."createdById"                         AS created_by_user_id,
  u.name                                  AS created_by_name,
  u.email                                 AS created_by_email,
  c."createdAt"                           AS created_at,
  c."createdAt"::date                     AS created_date,
  c."updatedAt"                           AS updated_at,
  c."authorizedAt"                        AS authorized_at,
  (c."authorizedAt" IS NOT NULL)          AS is_authorized,
  (c."spreadsheetId" IS NOT NULL)         AS is_provisioned,
  c.timezone                              AS timezone,
  c."dailyCap"                            AS daily_cap,
  (SELECT COUNT(*) FROM "SequenceStep" s WHERE s."campaignId" = c.id) AS step_count,
  COALESCE(ct.contacts, 0)                AS contacts,
  COALESCE(ct.contacts_queued, 0)         AS contacts_queued,
  COALESCE(ct.contacts_completed, 0)      AS contacts_completed,
  COALESCE(ct.contacts_bounced, 0)        AS contacts_bounced,
  COALESCE(ct.contacts_unsubscribed, 0)   AS contacts_unsubscribed,
  COALESCE(ct.contacts_failed, 0)         AS contacts_failed,
  COALESCE(ev.sends, 0)                   AS sends,
  COALESCE(ev.opens, 0)                   AS opens,
  COALESCE(ev.clicks, 0)                  AS clicks,
  COALESCE(ev.replies, 0)                 AS replies,
  COALESCE(ev.bounces, 0)                 AS bounces,
  COALESCE(ev.unsubscribes, 0)            AS unsubscribes,
  COALESCE(ev.failures, 0)                AS failures,
  COALESCE(ev.contacts_sent, 0)           AS contacts_sent,
  COALESCE(ev.contacts_opened, 0)         AS contacts_opened,
  COALESCE(ev.contacts_clicked, 0)        AS contacts_clicked,
  COALESCE(ev.contacts_replied, 0)        AS contacts_replied,
  -- Rates as 0–1 ratios over UNIQUE recipients reached.
  ROUND(ev.contacts_opened::numeric  / NULLIF(ev.contacts_sent, 0), 4) AS open_rate,
  ROUND(ev.contacts_clicked::numeric / NULLIF(ev.contacts_sent, 0), 4) AS click_rate,
  ROUND(ev.contacts_replied::numeric / NULLIF(ev.contacts_sent, 0), 4) AS reply_rate,
  ROUND(ev.bounces::numeric          / NULLIF(ev.sends, 0), 4)         AS bounce_rate,
  ROUND(ev.unsubscribes::numeric     / NULLIF(ev.sends, 0), 4)         AS unsubscribe_rate,
  ev.first_send_at,
  ev.last_send_at,
  ev.last_event_at
FROM "Campaign" c
JOIN organization o                      ON o.id = c."organizationId"
LEFT JOIN "user" u                       ON u.id = c."createdById"
LEFT JOIN analytics.campaign_event_totals   ev ON ev.campaign_id = c.id
LEFT JOIN analytics.campaign_contact_totals ct ON ct.campaign_id = c.id;

-- ── Users ──────────────────────────────────────────────────────────────────
-- One row per signed-up user, with the "campaigns by that user" counts the
-- dashboard is built around. `email` is included for support lookups — drop it
-- from this view (and re-run the migration) if you'd rather keep PII out of BI.
CREATE OR REPLACE VIEW analytics.users AS
SELECT
  u.id                                        AS user_id,
  u.name                                      AS user_name,
  u.email                                     AS email,
  split_part(u.email, '@', 2)                 AS email_domain,
  u."emailVerified"                           AS email_verified,
  u."createdAt"                               AS created_at,
  u."createdAt"::date                         AS signup_date,
  date_trunc('week',  u."createdAt")::date    AS signup_week,
  date_trunc('month', u."createdAt")::date    AS signup_month,
  mem.organization_count,
  mem.primary_organization_id,
  mem.primary_organization_name,
  mem.highest_role,
  (gsc.connection_count > 0)                  AS has_google_sending_connection,
  COALESCE(camp.campaigns_created, 0)         AS campaigns_created,
  COALESCE(camp.active_campaigns, 0)          AS active_campaigns,
  COALESCE(camp.completed_campaigns, 0)       AS completed_campaigns,
  COALESCE(camp.draft_campaigns, 0)           AS draft_campaigns,
  COALESCE(camp.contacts, 0)                  AS contacts_loaded,
  COALESCE(camp.sends, 0)                     AS emails_sent,
  COALESCE(camp.opens, 0)                     AS opens,
  COALESCE(camp.replies, 0)                   AS replies,
  COALESCE(tpl.template_count, 0)             AS templates_created,
  COALESCE(sub.subscriber_count, 0)           AS subscribers_added,
  camp.first_campaign_created_at,
  camp.last_campaign_created_at,
  camp.last_send_at,
  sess.last_session_at,
  -- Activation / retention helpers, ready to drop straight onto a scorecard.
  (COALESCE(camp.campaigns_created, 0) > 0)   AS has_created_campaign,
  (COALESCE(camp.sends, 0) > 0)               AS has_sent_email,
  GREATEST(
    COALESCE(sess.last_session_at, u."createdAt"),
    COALESCE(camp.last_campaign_created_at, u."createdAt"),
    COALESCE(camp.last_send_at, u."createdAt")
  )                                           AS last_active_at
FROM "user" u
LEFT JOIN LATERAL (
  SELECT
    COUNT(*)                                                    AS organization_count,
    (ARRAY_AGG(m."organizationId" ORDER BY m."createdAt"))[1]   AS primary_organization_id,
    (ARRAY_AGG(o.name           ORDER BY m."createdAt"))[1]     AS primary_organization_name,
    -- owner > admin > member, alphabetically ascending happens to order them
    -- the wrong way, so rank explicitly.
    MIN(CASE m.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END) AS role_rank,
    CASE MIN(CASE m.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END)
      WHEN 1 THEN 'owner' WHEN 2 THEN 'admin' ELSE 'member' END          AS highest_role
  FROM member m
  JOIN organization o ON o.id = m."organizationId"
  WHERE m."userId" = u.id
) mem ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS connection_count
  FROM "GoogleSendingConnection" g WHERE g."userId" = u.id
) gsc ON TRUE
LEFT JOIN LATERAL (
  SELECT
    COUNT(*)                                            AS campaigns_created,
    COUNT(*) FILTER (WHERE ac.status = 'ACTIVE')        AS active_campaigns,
    COUNT(*) FILTER (WHERE ac.status = 'COMPLETED')     AS completed_campaigns,
    COUNT(*) FILTER (WHERE ac.status = 'DRAFT')         AS draft_campaigns,
    SUM(ac.contacts)                                    AS contacts,
    SUM(ac.sends)                                       AS sends,
    SUM(ac.opens)                                       AS opens,
    SUM(ac.replies)                                     AS replies,
    MIN(ac.created_at)                                  AS first_campaign_created_at,
    MAX(ac.created_at)                                  AS last_campaign_created_at,
    MAX(ac.last_send_at)                                AS last_send_at
  FROM analytics.campaigns ac WHERE ac.created_by_user_id = u.id
) camp ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS template_count FROM "Template" t WHERE t."createdById" = u.id
) tpl ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS subscriber_count FROM "Subscriber" s WHERE s."createdById" = u.id
) sub ON TRUE
LEFT JOIN LATERAL (
  SELECT MAX(s."createdAt") AS last_session_at FROM session s WHERE s."userId" = u.id
) sess ON TRUE;

-- ── Organizations ──────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW analytics.organizations AS
SELECT
  o.id                                      AS organization_id,
  o.name                                    AS organization_name,
  o.slug                                    AS organization_slug,
  o."createdAt"                             AS created_at,
  o."createdAt"::date                       AS created_date,
  date_trunc('month', o."createdAt")::date  AS created_month,
  -- BYO Google app vs. InboxRow's centralized OAuth client. The credentials
  -- themselves are encrypted and never exposed here — only whether they exist.
  (o."googleClientId" IS NOT NULL)          AS uses_own_google_app,
  COALESCE(mem.member_count, 0)             AS members,
  COALESCE(inv.pending_invitations, 0)      AS pending_invitations,
  COALESCE(gsc.connection_count, 0)         AS connected_google_accounts,
  COALESCE(camp.campaigns, 0)               AS campaigns,
  COALESCE(camp.active_campaigns, 0)        AS active_campaigns,
  COALESCE(camp.sends, 0)                   AS emails_sent,
  COALESCE(camp.opens, 0)                   AS opens,
  COALESCE(camp.replies, 0)                 AS replies,
  COALESCE(sub.subscriber_count, 0)         AS subscribers,
  COALESCE(tpl.template_count, 0)           AS templates,
  ROUND(camp.opens::numeric   / NULLIF(camp.sends, 0), 4) AS open_rate,
  ROUND(camp.replies::numeric / NULLIF(camp.sends, 0), 4) AS reply_rate,
  camp.last_campaign_created_at,
  camp.last_send_at
FROM organization o
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS member_count FROM member m WHERE m."organizationId" = o.id
) mem ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS pending_invitations
  FROM invitation i WHERE i."organizationId" = o.id AND i.status = 'pending'
) inv ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS connection_count
  FROM "GoogleSendingConnection" g WHERE g."organizationId" = o.id
) gsc ON TRUE
LEFT JOIN LATERAL (
  SELECT
    COUNT(*)                                        AS campaigns,
    COUNT(*) FILTER (WHERE ac.status = 'ACTIVE')    AS active_campaigns,
    SUM(ac.sends)                                   AS sends,
    SUM(ac.opens)                                   AS opens,
    SUM(ac.replies)                                 AS replies,
    MAX(ac.created_at)                              AS last_campaign_created_at,
    MAX(ac.last_send_at)                            AS last_send_at
  FROM analytics.campaigns ac WHERE ac.organization_id = o.id
) camp ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS subscriber_count
  FROM "Subscriber" s WHERE s."organizationId" = o.id
) sub ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS template_count
  FROM "Template" t WHERE t."organizationId" = o.id
) tpl ON TRUE;

-- ── Event stream, bucketed by day ──────────────────────────────────────────
-- The long/tidy shape Looker time-series charts want: one row per
-- (day, campaign, event type). Break down by `event_type` to get the usual
-- sent/open/click stack without writing a custom query.
CREATE OR REPLACE VIEW analytics.campaign_events_daily AS
SELECT
  e."createdAt"::date               AS event_date,
  e.type::text                      AS event_type,
  c.id                              AS campaign_id,
  c.name                            AS campaign_name,
  c."organizationId"                AS organization_id,
  o.name                            AS organization_name,
  c."createdById"                   AS created_by_user_id,
  u.email                           AS created_by_email,
  e."stepOrder"                     AS step_order,
  COUNT(*)                          AS events,
  COUNT(DISTINCT e."contactId")     AS unique_contacts
FROM "Event" e
JOIN "Campaign" c   ON c.id = e."campaignId"
JOIN organization o ON o.id = c."organizationId"
LEFT JOIN "user" u  ON u.id = c."createdById"
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9;

-- ── Platform daily metrics ─────────────────────────────────────────────────
-- One row per calendar day from the first signup through today, with zero-filled
-- gaps so Looker's time series don't jump over quiet days. This is the "growth"
-- source: new users, new orgs, new campaigns, and send volume side by side.
CREATE OR REPLACE VIEW analytics.daily_metrics AS
WITH bounds AS (
  SELECT LEAST(
           COALESCE((SELECT MIN("createdAt")::date FROM "user"), CURRENT_DATE),
           COALESCE((SELECT MIN("createdAt")::date FROM organization), CURRENT_DATE)
         ) AS start_date
),
spine AS (
  SELECT generate_series(b.start_date, CURRENT_DATE, INTERVAL '1 day')::date AS metric_date
  FROM bounds b
)
SELECT
  s.metric_date,
  date_trunc('week',  s.metric_date)::date AS metric_week,
  date_trunc('month', s.metric_date)::date AS metric_month,
  COALESCE(nu.new_users, 0)          AS new_users,
  COALESCE(no_.new_organizations, 0) AS new_organizations,
  COALESCE(nc.new_campaigns, 0)      AS new_campaigns,
  COALESCE(ns.new_subscribers, 0)    AS new_subscribers,
  COALESCE(ev.sends, 0)              AS sends,
  COALESCE(ev.opens, 0)              AS opens,
  COALESCE(ev.clicks, 0)             AS clicks,
  COALESCE(ev.replies, 0)            AS replies,
  COALESCE(ev.bounces, 0)            AS bounces,
  COALESCE(ev.unsubscribes, 0)       AS unsubscribes,
  COALESCE(ev.failures, 0)           AS failures,
  COALESCE(ev.sending_campaigns, 0)  AS sending_campaigns,
  COALESCE(act.active_users, 0)      AS active_senders,
  -- Running totals, so a single chart can show cumulative growth.
  SUM(COALESCE(nu.new_users, 0))          OVER (ORDER BY s.metric_date) AS cumulative_users,
  SUM(COALESCE(no_.new_organizations, 0)) OVER (ORDER BY s.metric_date) AS cumulative_organizations,
  SUM(COALESCE(nc.new_campaigns, 0))      OVER (ORDER BY s.metric_date) AS cumulative_campaigns
FROM spine s
LEFT JOIN (
  SELECT "createdAt"::date AS d, COUNT(*) AS new_users FROM "user" GROUP BY 1
) nu ON nu.d = s.metric_date
LEFT JOIN (
  SELECT "createdAt"::date AS d, COUNT(*) AS new_organizations FROM organization GROUP BY 1
) no_ ON no_.d = s.metric_date
LEFT JOIN (
  SELECT "createdAt"::date AS d, COUNT(*) AS new_campaigns FROM "Campaign" GROUP BY 1
) nc ON nc.d = s.metric_date
LEFT JOIN (
  SELECT "subscribedAt"::date AS d, COUNT(*) AS new_subscribers FROM "Subscriber" GROUP BY 1
) ns ON ns.d = s.metric_date
LEFT JOIN (
  SELECT
    "createdAt"::date                              AS d,
    COUNT(*) FILTER (WHERE type = 'SENT')          AS sends,
    COUNT(*) FILTER (WHERE type = 'OPEN')          AS opens,
    COUNT(*) FILTER (WHERE type = 'CLICK')         AS clicks,
    COUNT(*) FILTER (WHERE type = 'REPLY')         AS replies,
    COUNT(*) FILTER (WHERE type = 'BOUNCE')        AS bounces,
    COUNT(*) FILTER (WHERE type = 'UNSUBSCRIBE')   AS unsubscribes,
    COUNT(*) FILTER (WHERE type = 'FAILED')        AS failures,
    COUNT(DISTINCT "campaignId") FILTER (WHERE type = 'SENT') AS sending_campaigns
  FROM "Event" GROUP BY 1
) ev ON ev.d = s.metric_date
LEFT JOIN (
  SELECT e."createdAt"::date AS d, COUNT(DISTINCT c."createdById") AS active_users
  FROM "Event" e JOIN "Campaign" c ON c.id = e."campaignId"
  WHERE e.type = 'SENT'
  GROUP BY 1
) act ON act.d = s.metric_date;

-- ── Link clicks ────────────────────────────────────────────────────────────
-- Click events carry the destination URL in metadata.url (see /api/track/click).
CREATE OR REPLACE VIEW analytics.link_clicks AS
SELECT
  e.metadata ->> 'url'              AS url,
  c.id                              AS campaign_id,
  c.name                            AS campaign_name,
  c."organizationId"                AS organization_id,
  o.name                            AS organization_name,
  e."createdAt"::date               AS click_date,
  COUNT(*)                          AS clicks,
  COUNT(DISTINCT e."contactId")     AS unique_clickers
FROM "Event" e
JOIN "Campaign" c   ON c.id = e."campaignId"
JOIN organization o ON o.id = c."organizationId"
WHERE e.type = 'CLICK' AND e.metadata ->> 'url' IS NOT NULL
GROUP BY 1, 2, 3, 4, 5, 6;

-- ── Overview ───────────────────────────────────────────────────────────────
-- Single row of platform totals — wire straight into Looker scorecards.
CREATE OR REPLACE VIEW analytics.overview AS
SELECT
  (SELECT COUNT(*) FROM "user")                                         AS total_users,
  (SELECT COUNT(*) FROM "user" WHERE "createdAt" > NOW() - INTERVAL '30 days') AS new_users_30d,
  (SELECT COUNT(*) FROM organization)                                   AS total_organizations,
  (SELECT COUNT(*) FROM "Campaign")                                     AS total_campaigns,
  (SELECT COUNT(*) FROM "Campaign" WHERE status = 'ACTIVE')             AS active_campaigns,
  (SELECT COUNT(*) FROM "Campaign" WHERE "createdAt" > NOW() - INTERVAL '30 days') AS new_campaigns_30d,
  (SELECT COUNT(*) FROM "Contact")                                      AS total_contacts,
  (SELECT COUNT(*) FROM "Subscriber")                                   AS total_subscribers,
  (SELECT COUNT(DISTINCT "userId") FROM "GoogleSendingConnection")      AS users_with_google_connected,
  (SELECT COUNT(DISTINCT "createdById") FROM "Campaign" WHERE "createdById" IS NOT NULL) AS users_who_created_a_campaign,
  (SELECT COUNT(*) FROM "Event" WHERE type = 'SENT')                    AS emails_sent,
  (SELECT COUNT(*) FROM "Event" WHERE type = 'OPEN')                    AS opens,
  (SELECT COUNT(*) FROM "Event" WHERE type = 'CLICK')                   AS clicks,
  (SELECT COUNT(*) FROM "Event" WHERE type = 'REPLY')                   AS replies,
  (SELECT COUNT(*) FROM "Event" WHERE type = 'BOUNCE')                  AS bounces,
  ROUND(
    (SELECT COUNT(*) FROM "Event" WHERE type = 'SENT')::numeric
      / NULLIF((SELECT COUNT(*) FROM "user"), 0), 2
  )                                                                     AS emails_sent_per_user;

-- ── Grants ─────────────────────────────────────────────────────────────────
-- The Looker role is created out-of-band (scripts/looker/create-readonly-role.sql,
-- which holds a password and so is never run by a migration). Re-granting on every
-- deploy keeps newly added views readable without touching the role again.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'looker_ro') THEN
    GRANT USAGE ON SCHEMA analytics TO looker_ro;
    GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO looker_ro;
    ALTER DEFAULT PRIVILEGES IN SCHEMA analytics GRANT SELECT ON TABLES TO looker_ro;
  END IF;
END
$$;
