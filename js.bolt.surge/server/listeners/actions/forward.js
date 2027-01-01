export default function forwardCallback() {
  return async ({ ack, body, action, client }) => {
    await ack();
    const { email, source, target } = JSON.parse(action.value);
    const file = body.message?.files?.[0]?.id;
    const thread = body.message?.thread_ts;
    if (source !== body.channel?.id || !file || !thread) {
      await client.chat.postEphemeral({
        channel: body.channel.id,
        user: body.user.id,
        text: "Open the original Markdown reply to forward it.",
      });
      return;
    }
    await client.views.open({
      trigger_id: body.trigger_id,
      view: {
        type: "modal",
        callback_id: "forward_submit",
        private_metadata: JSON.stringify({ source, email, thread, file }),
        title: { type: "plain_text", text: "Forward Markdown" },
        submit: { type: "plain_text", text: "Send copy" },
        blocks: [
          {
            type: "section",
            text: {
              type: "plain_text",
              text: "Everyone in the destination can read this copy. Choose an unshared channel where you and Surge are members. Private mail stays in private channels.",
            },
          },
          {
            type: "input",
            block_id: "destination",
            label: {
              type: "plain_text",
              text: target ? "Suggested destination" : "Destination",
            },
            element: {
              type: "conversations_select",
              action_id: "channel",
              initial_conversation: target,
              filter: {
                include: ["public", "private"],
                exclude_external_shared_channels: true,
              },
            },
          },
        ],
      },
    });
  };
}
