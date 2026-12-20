import { maxRules, ownedRules } from "../../lib/routes.js";
import { publishHome, ruleKey, updateRules } from "../views/app-home.js";

const plain = (text) => ({ type: "plain_text", text });
const input = (id, label, element, optional = false) => ({
  type: "input",
  block_id: id,
  label: plain(label),
  optional,
  element: { action_id: id, ...element },
});
const channel = {
  type: "conversations_select",
  filter: {
    include: ["public", "private"],
    exclude_external_shared_channels: true,
  },
};
const modes = [
  { text: plain("Suggest — review before copying"), value: "suggest" },
  { text: plain("Auto — copy without review"), value: "auto" },
];
const modal = {
  type: "modal",
  callback_id: "save_rule",
  title: plain("Add routing rule"),
  submit: plain("Save"),
  blocks: [
    input("source", "Source channel", channel),
    input("target", "Destination channel", channel),
    {
      type: "section",
      text: plain(
        "You and Surge must belong to both channels. Enter a sender, an interest, or both.",
      ),
    },
    input(
      "sender",
      "Exact sender email",
      { type: "plain_text_input", max_length: 254 },
      true,
    ),
    input(
      "interest",
      "Interest in your own words",
      { type: "plain_text_input", multiline: true, max_length: 1000 },
      true,
    ),
    input("mode", "Delivery", {
      type: "radio_buttons",
      options: modes,
      initial_option: modes[0],
    }),
    {
      type: "section",
      text: plain(
        "Auto can use AI to match interests and copies matching emails to everyone in the destination without review. AI can make mistakes and expose sensitive content.",
      ),
    },
  ],
};

export function addRuleCallback(options) {
  return async (args) => {
    await args.ack();
    const previous = await ownedRules(options, args.context, args.body.user.id);
    if (!previous || previous.rules.length >= maxRules) return;
    await args.client.views.open({
      trigger_id: args.body.trigger_id,
      view: modal,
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
    if (rules.length === previous.rules.length)
      return publishHome(
        options,
        args,
        args.body.user.id,
        "Rules changed. Review the latest list and try again.",
      );
    await updateRules(options, args, previous, rules);
  };
}
