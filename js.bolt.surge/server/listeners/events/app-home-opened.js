import { createHash } from "node:crypto";
import { loadRules } from "../../lib/routes.js";
import { buildAppHomeBlocks } from "../views/app-home.js";

export const maxRules = 12;
const plain = (text) => ({ type: "plain_text", text });
const button = (action_id, label) => ({
  type: "button",
  action_id,
  text: plain(label),
});

// Bind removal to the displayed rule, not just its position on a stale Home.
export function ruleKey(rule, index) {
  return `${index}:${createHash("sha256").update(JSON.stringify(rule)).digest("hex")}`;
}
function ruleBlocks(rules, notice) {
  const blocks = [
    {
      type: "header",
      text: plain(`Routing rules (${rules.length}/${maxRules})`),
    },
  ];
  if (notice) blocks.push({ type: "section", text: plain(notice) });
  for (const [index, rule] of rules.entries()) {
    const { source, target, mode, sender, interest } = rule;
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: `<#${source}> → <#${target}> · ${mode}` },
      fields: [sender && `From: ${sender}`, interest && `Interest: ${interest}`]
        .filter(Boolean)
        .map(plain),
      accessory: {
        ...button("remove_rule", "Remove"),
        value: ruleKey(rule, index),
      },
    });
  }
  if (rules.length < maxRules)
    blocks.push({
      type: "actions",
      elements: [button("add_rule", "Add rule")],
    });
  return blocks;
}

export async function publishHome(
  { db, loadRules: load = loadRules },
  { client, context, logger },
  user,
  notice,
) {
  const scope = {
    teamId: context.teamId,
    enterpriseId: context.isEnterpriseInstall
      ? context.enterpriseId
      : undefined,
  };
  const [balance, delivered, installation] = await Promise.all([
    db.getBalance(scope),
    db.getUsageCount(scope),
    load(db, context).catch((error) => {
      logger.error("Failed to load rules", error);
      return null;
    }),
  ]);
  const blocks = buildAppHomeBlocks({
    botUserId: context.botUserId,
    balance,
    delivered,
  });
  if (installation?.owner && installation.owner === user)
    blocks.push(...ruleBlocks(installation.rules, notice));
  await client.views.publish({ user_id: user, view: { type: "home", blocks } });
}

export default function appHomeOpenedCallback(options) {
  return async (args) => {
    const { event, context, logger } = args;
    if (event.tab !== "home" || !context.botUserId) return;
    try {
      await publishHome(options, args, event.user);
    } catch (error) {
      logger.error("Failed to publish app home view", error);
    }
  };
}
