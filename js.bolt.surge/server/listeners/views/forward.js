import { downloadMarkdown, forward } from "../../lib/forward.js";
export default function forwardViewCallback({ db, download = fetch }) {
  return async ({ ack, body, client, context, view, logger }) => {
    await ack();
    const { source, email, thread, file } = JSON.parse(view.private_metadata);
    const target = view.state.values.destination.channel.selected_conversation;
    const user = body.user.id;
    const notify = (text) =>
      client.chat.postEphemeral({
        channel: source,
        thread_ts: thread,
        user,
        text,
      });
    try {
      const markdown = await downloadMarkdown({
        client,
        context,
        file,
        source,
        thread,
        download,
      });
      const sent = await forward({
        db,
        client,
        context,
        source,
        target,
        user,
        email,
        thread,
        ...markdown,
      });
      if (!sent) {
        await notify(
          "Already attempted. Check the destination before sending another copy.",
        );
      }
    } catch {
      logger.warn("Markdown forward not confirmed");
      await notify(
        "Could not confirm delivery. Check the destination, channel privacy and both memberships.",
      );
    }
  };
}
