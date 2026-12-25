import { publishHome } from "../views/app-home.js";
export default function appHomeOpenedCallback(options) {
  return async (args) => {
    const { event, context, logger } = args;
    if (event.tab !== "home" || !context.botUserId) {
      return;
    }
    try {
      await publishHome(options, args, event.user);
    } catch (error) {
      logger.error("Failed to publish app home view", error);
    }
  };
}
