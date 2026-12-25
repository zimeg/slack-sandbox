import { forward } from "../../lib/forward.js";
export default function forwardViewCallback({ db, download = fetch }) {
  return async ({ ack, body, client, context, view, logger }) => {
    await ack();
    const { source, email, thread, file } = JSON.parse(view.private_metadata);
    const target = view.state.values.destination.channel.selected_conversation;
    const user = body.user.id;
    try {
      await forward({
        db,
        client,
        context,
        source,
        target,
        user,
        email,
        thread,
        file,
        download,
      });
    } catch {
      logger.warn("Markdown forward not confirmed");
      await client.chat.postEphemeral({
        channel: source,
        thread_ts: thread,
        user,
        text: "Could not confirm delivery. Check the destination, channel privacy and both memberships before retrying.",
      });
    }
  };
}
