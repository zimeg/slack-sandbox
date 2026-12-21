import { createHash } from "node:crypto";
import { loadRules, maxRules, saveRules } from "../../lib/routes.js";
/**
 * Build the App Home view blocks.
 * @param {Object} params
 * @param {string} params.botUserId
 * @param {number} params.balance
 * @param {number} params.delivered
 * @returns {import("@slack/types").KnownBlock[]}
 */
export function buildAppHomeBlocks({ botUserId, balance, delivered }) {
  return [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: ":mailbox_with_mail: surge",
        emoji: true,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `<@${botUserId}> delivers email as markdown to channels around.`,
      },
    },
    {
      type: "divider",
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Quick Start*\n1. Set up <https://slack.com/help/articles/206819278-Send-emails-to-Slack|email forwarding> to a channel\n2. Invite <@${botUserId}> to that channel\n3. Wait for emails to arrive as markdown in threads`,
      },
    },
    {
      type: "divider",
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Messages delivered:* ${delivered.toLocaleString()}\n*Stamps remaining:* ${balance.toLocaleString()}`,
      },
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: {
            type: "plain_text",
            text: "Order more stamps",
            emoji: true,
          },
          action_id: "order_stamps",
        },
      ],
    },
  ];
}

// Bind removal to the displayed rule, not just its position on a stale Home.
export function ruleKey(rule, index) {
  return `${index}:${createHash("sha256").update(JSON.stringify(rule)).digest("hex")}`;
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
  if (installation?.owner && installation.owner === user) {
    blocks.push({
      type: "header",
      text: {
        type: "plain_text",
        text: `Routing rules (${installation.rules.length}/${maxRules})`,
      },
    });
    if (notice) {
      blocks.push({
        type: "section",
        text: { type: "plain_text", text: notice },
      });
    }
    for (const [index, rule] of installation.rules.entries()) {
      const { source, target, mode, sender, interest } = rule;
      blocks.push({
        type: "section",
        text: { type: "mrkdwn", text: `<#${source}> → <#${target}> · ${mode}` },
        fields: [
          sender && `From: ${sender}`,
          interest && `Interest: ${interest}`,
        ]
          .filter(Boolean)
          .map((text) => ({ type: "plain_text", text })),
        accessory: {
          type: "button",
          action_id: "remove_rule",
          text: { type: "plain_text", text: "Remove" },
          value: ruleKey(rule, index),
        },
      });
    }
    if (installation.rules.length < maxRules) {
      blocks.push({
        type: "actions",
        elements: [
          {
            type: "button",
            action_id: "add_rule",
            text: { type: "plain_text", text: "Add rule" },
          },
        ],
      });
    }
  }
  await client.views.publish({ user_id: user, view: { type: "home", blocks } });
}

export async function updateRules(options, args, previous, rules) {
  const saved = await (options.saveRules ?? saveRules)(
    options.db,
    args.context,
    previous,
    rules,
  );
  await publishHome(
    options,
    args,
    args.body.user.id,
    saved ? undefined : "Rules changed. Review the latest list and try again.",
  );
}
