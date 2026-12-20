import { checkChannels, loadRules, saveRules } from "../lib/routes.js";
import { maxRules, publishHome, ruleKey } from "./events/app-home-opened.js";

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

export function registerRules(
  app,
  {
    db,
    loadRules: load = loadRules,
    saveRules: save = saveRules,
    checkChannels: check = checkChannels,
  },
) {
  async function owned({ body, context }) {
    const previous = await load(db, context);
    return previous?.owner && previous.owner === body.user.id ? previous : null;
  }
  const refresh = (args, notice) =>
    publishHome({ db, loadRules: load }, args, args.body.user.id, notice);
  async function commit(args, previous, rules) {
    const saved = await save(db, args.context, previous, rules);
    await refresh(args, saved ? undefined : conflict);
  }
  app.view("save_rule", async (args) => {
    const v = args.view.state.values;
    const source = v.source.source.selected_conversation;
    const target = v.target.target.selected_conversation;
    const sender = (v.sender.sender.value ?? "").trim().toLowerCase();
    const interest = (v.interest.interest.value ?? "").trim();
    const mode = v.mode.mode.selected_option?.value;
    const errors = {};
    if (!sender && !interest)
      errors.sender = "Enter an email or describe an interest.";
    if (
      sender &&
      !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(
        sender,
      )
    )
      errors.sender = "Enter one exact email address.";
    if (!source || !target || source === target)
      errors.target = "Choose two different channels.";
    if (!modes.some((option) => option.value === mode))
      errors.mode = "Choose a delivery mode.";
    if (Object.keys(errors).length)
      return args.ack({ response_action: "errors", errors });
    await args.ack();
    const previous = await owned(args);
    if (!previous) return;
    if (previous.rules.length >= maxRules)
      return refresh(args, "Remove a rule before adding another.");
    try {
      await check(args.client, source, target, args.body.user.id);
    } catch {
      return refresh(
        args,
        "Rule not saved. Choose unshared, active channels you and Surge belong to. Private channels cannot route to public ones.",
      );
    }
    await commit(args, previous, [
      ...previous.rules,
      { source, target, sender, interest, mode },
    ]);
  });
  const conflict = "Rules changed. Review the latest list and try again.";
  app.action("remove_rule", async (args) => {
    await args.ack();
    const previous = await owned(args);
    if (!previous) return;
    const rules = previous.rules.filter(
      (rule, index) => ruleKey(rule, index) !== args.action.value,
    );
    if (rules.length === previous.rules.length) return refresh(args, conflict);
    await commit(args, previous, rules);
  });
  app.action("add_rule", async (args) => {
    await args.ack();
    const previous = await owned(args);
    if (!previous || previous.rules.length >= maxRules) return;
    await args.client.views.open({
      trigger_id: args.body.trigger_id,
      view: modal,
    });
  });
}
