import { decide } from "./decide.js";
export const maxRules = 12;
export async function loadRules(
  db,
  { teamId, botUserId, isEnterpriseInstall },
) {
  if (!teamId || !botUserId || isEnterpriseInstall) {
    return null;
  }
  const [row] =
    await db.query`SELECT id, user_id AS owner, rules FROM installations
WHERE team_id=${teamId} AND bot_user_id=${botUserId} AND NOT is_enterprise_install AND deleted_at IS NULL
ORDER BY COALESCE(updated_at,created_at) DESC,id DESC LIMIT 1`;
  return row ?? null;
}
export async function saveRules(
  db,
  { teamId, botUserId, isEnterpriseInstall },
  previous,
  nextRules,
) {
  if (
    !teamId ||
    !botUserId ||
    isEnterpriseInstall ||
    nextRules.length > maxRules
  ) {
    return false;
  }
  const rows =
    await db.query`UPDATE installations SET rules=${JSON.stringify(nextRules)}::jsonb
WHERE id=${previous.id} AND team_id=${teamId} AND bot_user_id=${botUserId} AND user_id=${previous.owner}
AND NOT is_enterprise_install AND deleted_at IS NULL AND rules=${JSON.stringify(previous.rules)}::jsonb RETURNING id`;
  return rows.length === 1;
}
async function member(client, channel, user) {
  let cursor;
  do {
    const page = await client.conversations.members({
      channel,
      limit: 200,
      cursor,
    });
    if (page.members?.includes(user)) {
      return;
    }
    cursor = page.response_metadata?.next_cursor;
  } while (cursor);
  throw new Error("Join both channels first.");
}
export async function checkChannels(client, source, target, user) {
  if (
    !user ||
    source === target ||
    ![source, target].every((id) => /^[CG][A-Z0-9]+$/.test(id))
  ) {
    throw new Error("Choose two distinct channels.");
  }
  const [from, to] = await Promise.all(
    [source, target].map(async (id) => {
      const { channel: c } = await client.conversations.info({ channel: id });
      if (
        c?.id !== id ||
        !c.is_member ||
        !(c.is_channel || c.is_group) ||
        c.is_mpim ||
        c.is_archived ||
        c.is_shared !== false ||
        c.is_ext_shared ||
        c.is_pending_ext_shared ||
        typeof c.is_private !== "boolean"
      ) {
        throw new Error("Invite Surge to both active, unshared channels.");
      }
      return c;
    }),
  );
  if (from.is_private && !to.is_private) {
    throw new Error("Choose a private destination.");
  }
  await Promise.all([source, target].map((id) => member(client, id, user)));
}
export async function ownedRules(
  { db, loadRules: load = loadRules },
  context,
  user,
) {
  const previous = await load(db, context);
  return previous?.owner && previous.owner === user ? previous : null;
}
export async function routeEmail({
  db,
  context,
  source,
  file,
  content,
  model,
  generate,
  logger,
}) {
  try {
    const settings = await loadRules(db, context);
    const rules =
      settings?.rules.filter((rule) => rule.source === source) ?? [];
    if (!rules.length) {
      return {};
    }
    const decision = await decide({ rules, file, content, generate, model });
    return { settings, decision };
  } catch {
    logger.warn("Routing unavailable; keeping manual delivery");
    return {};
  }
}
