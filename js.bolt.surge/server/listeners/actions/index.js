import {
  deliveryFeedbackCallback,
  deliveryFeedbackDetailsCallback,
} from "./delivery-feedback.js";
import forwardCallback from "./forward.js";
import orderStampsCallback from "./order-stamps.js";
import { addRuleCallback, removeRuleCallback } from "./rules.js";

/**
 * @typedef {Object} ActionOptions
 * @property {import("../../lib/database/index.js").Database} db
 */

/**
 * Register all action listeners on the Bolt app.
 * @param {import("@slack/bolt").App} app
 * @param {ActionOptions} options
 */
export function registerActions(app, options) {
  app.action("email_delivery_feedback", deliveryFeedbackCallback(options));
  app.action("delivery_feedback_details", deliveryFeedbackDetailsCallback());
  app.action("order_stamps", orderStampsCallback(options));
  app.action("add_rule", addRuleCallback(options));
  app.action("remove_rule", removeRuleCallback(options));
  app.action("forward_mail", forwardCallback());
}
