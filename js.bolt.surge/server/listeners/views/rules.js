import { checkChannels, maxRules, ownedRules } from "../../lib/routes.js";
import { publishHome, updateRules } from "./app-home.js";
export default function saveRuleCallback(options) {
  return async (args) => {
    const v = args.view.state.values;
    const source = v.source.source.selected_conversation;
    const target = v.target.target.selected_conversation;
    const sender = (v.sender.sender.value ?? "").trim().toLowerCase();
    const interest = (v.interest.interest.value ?? "").trim();
    const mode = v.mode.mode.selected_option?.value;
    const errors = {};
    if (!sender && !interest) {
      errors.sender = "Enter an email or describe an interest.";
    }
    if (
      sender &&
      !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(
        sender,
      )
    ) {
      errors.sender = "Enter one exact email address.";
    }
    if (!source || !target || source === target) {
      errors.target = "Choose two different channels.";
    }
    if (!["auto", "suggest"].includes(mode)) {
      errors.mode = "Choose a delivery mode.";
    }
    if (Object.keys(errors).length) {
      return args.ack({ response_action: "errors", errors });
    }
    await args.ack();
    const previous = await ownedRules(options, args.context, args.body.user.id);
    if (!previous) {
      return;
    }
    if (previous.rules.length >= maxRules) {
      return publishHome(
        options,
        args,
        args.body.user.id,
        "Remove a rule before adding another.",
      );
    }
    try {
      await (options.checkChannels ?? checkChannels)(
        args.client,
        source,
        target,
        args.body.user.id,
      );
    } catch {
      return publishHome(
        options,
        args,
        args.body.user.id,
        "Rule not saved. Choose unshared, active channels you and Surge belong to. Private channels cannot route to public ones.",
      );
    }
    await updateRules(options, args, previous, [
      ...previous.rules,
      { source, target, sender, interest, mode },
    ]);
  };
}
