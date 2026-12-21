import { maxRules, ownedRules } from "../../lib/routes.js";
import { publishHome, ruleKey, updateRules } from "../views/app-home.js";
export function addRuleCallback(options) {
  return async (args) => {
    await args.ack();
    const previous = await ownedRules(options, args.context, args.body.user.id);
    if (!previous || previous.rules.length >= maxRules) {
      return;
    }
    await args.client.views.open({
      trigger_id: args.body.trigger_id,
      view: {
        type: "modal",
        callback_id: "save_rule",
        title: { type: "plain_text", text: "Add routing rule" },
        submit: { type: "plain_text", text: "Save" },
        blocks: [
          {
            type: "input",
            block_id: "source",
            label: { type: "plain_text", text: "Source channel" },
            optional: false,
            element: {
              action_id: "source",
              type: "conversations_select",
              filter: {
                include: ["public", "private"],
                exclude_external_shared_channels: true,
              },
            },
          },
          {
            type: "input",
            block_id: "target",
            label: { type: "plain_text", text: "Destination channel" },
            optional: false,
            element: {
              action_id: "target",
              type: "conversations_select",
              filter: {
                include: ["public", "private"],
                exclude_external_shared_channels: true,
              },
            },
          },
          {
            type: "section",
            text: {
              type: "plain_text",
              text: "You and Surge must belong to both channels. Enter a sender, an interest, or both.",
            },
          },
          {
            type: "input",
            block_id: "sender",
            label: { type: "plain_text", text: "Exact sender email" },
            optional: true,
            element: {
              action_id: "sender",
              type: "plain_text_input",
              max_length: 254,
            },
          },
          {
            type: "input",
            block_id: "interest",
            label: { type: "plain_text", text: "Interest in your own words" },
            optional: true,
            element: {
              action_id: "interest",
              type: "plain_text_input",
              multiline: true,
              max_length: 1000,
            },
          },
          {
            type: "input",
            block_id: "mode",
            label: { type: "plain_text", text: "Delivery" },
            optional: false,
            element: {
              action_id: "mode",
              type: "radio_buttons",
              options: [
                {
                  text: {
                    type: "plain_text",
                    text: "Suggest — review before copying",
                  },
                  value: "suggest",
                },
                {
                  text: {
                    type: "plain_text",
                    text: "Auto — copy without review",
                  },
                  value: "auto",
                },
              ],
              initial_option: {
                text: {
                  type: "plain_text",
                  text: "Suggest — review before copying",
                },
                value: "suggest",
              },
            },
          },
          {
            type: "section",
            text: {
              type: "plain_text",
              text: "Auto can use AI to match interests and copies matching emails to everyone in the destination without review. AI can make mistakes and expose sensitive content.",
            },
          },
        ],
      },
    });
  };
}
export function removeRuleCallback(options) {
  return async (args) => {
    await args.ack();
    const previous = await ownedRules(options, args.context, args.body.user.id);
    if (!previous) {
      return;
    }
    const rules = previous.rules.filter(
      (rule, index) => ruleKey(rule, index) !== args.action.value,
    );
    if (rules.length === previous.rules.length) {
      return publishHome(
        options,
        args,
        args.body.user.id,
        "Rules changed. Review the latest list and try again.",
      );
    }
    await updateRules(options, args, previous, rules);
  };
}
