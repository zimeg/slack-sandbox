import { claim } from "../lib/claim.js";
import { checkChannels, loadRules } from "../lib/routes.js";

const plain = (text) => ({ type: "plain_text", text });
export function control(email, source, target) {
  return {
    type: "actions",
    elements: [
      {
        type: "button",
        action_id: "forward_mail",
        text: plain(target ? "Review suggestion" : "Forward Markdown"),
        value: JSON.stringify({ email, source, target }),
      },
    ],
  };
}
export async function forward({
  db,
  client,
  context,
  source,
  target,
  user,
  email,
  thread,
  content,
  filename,
  settings,
}) {
  if (
    !context.teamId ||
    !email ||
    !thread ||
    !content ||
    !filename.endsWith(".md")
  ) {
    throw new Error("Missing delivery details");
  }
  await checkChannels(client, source, target, user);
  if (settings) {
    const current = await loadRules(db, context);
    if (
      !current ||
      current.owner !== user ||
      current.id !== settings.id ||
      JSON.stringify(current.rules) !== JSON.stringify(settings.rules)
    ) {
      throw new Error("Rules changed");
    }
  }
  if (!(await claim(db, context.teamId, email, target, Boolean(settings)))) {
    return false;
  }
  await client.filesUploadV2({ channel_id: target, filename, content });
  await client.chat.postMessage({
    channel: source,
    thread_ts: thread,
    text: `📮 Markdown sent to <#${target}>.`,
  });
  return true;
}
export function registerForward(app, { db, download = fetch }) {
  app.action("forward_mail", async ({ ack, body, action, client }) => {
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
        title: plain("Forward Markdown"),
        submit: plain("Send copy"),
        blocks: [
          {
            type: "section",
            text: plain(
              "Everyone in the destination can read this copy. Choose an unshared channel where you and Surge are members. Private mail stays in private channels.",
            ),
          },
          {
            type: "input",
            block_id: "destination",
            label: plain(target ? "Suggested destination" : "Destination"),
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
  });
  app.view(
    "forward_submit",
    async ({ ack, body, client, context, view, logger }) => {
      await ack();
      const { source, email, thread, file } = JSON.parse(view.private_metadata);
      const target =
        view.state.values.destination.channel.selected_conversation;
      const user = body.user.id;
      const notify = (text) =>
        client.chat.postEphemeral({
          channel: source,
          thread_ts: thread,
          user,
          text,
        });
      try {
        const { file: md } = await client.files.info({ file });
        const shares =
          md.shares?.public?.[source] ?? md.shares?.private?.[source];
        const url = new URL(md.url_private_download);
        if (
          !context.botUserId ||
          md.user !== context.botUserId ||
          md.id !== file ||
          !shares?.some((s) => s.thread_ts === thread) ||
          url.origin !== "https://files.slack.com" ||
          !context.botToken
        ) {
          throw new Error("Invalid source");
        }
        const response = await download(url, {
          headers: { Authorization: `Bearer ${context.botToken}` },
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        });
        if (
          !response.ok ||
          response.headers.get("content-type")?.includes("text/html")
        ) {
          throw new Error("Download failed");
        }
        const sent = await forward({
          db,
          client,
          context,
          source,
          target,
          user,
          email,
          thread,
          content: await response.text(),
          filename: md.name,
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
    },
  );
}
