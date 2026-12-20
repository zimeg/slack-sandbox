import { claim } from "./claim.js";
import { checkChannels, loadRules } from "./routes.js";

export async function forward({
  db,
  client,
  context,
  source,
  target,
  user,
  email,
  thread,
  file,
  download = fetch,
  content,
  filename,
  settings,
}) {
  if (!context.teamId || !email || !thread) {
    throw new Error("Missing delivery details");
  }
  await checkChannels(client, source, target, user);
  if (file) {
    const { file: md } = await client.files.info({ file });
    const shares = md.shares?.public?.[source] ?? md.shares?.private?.[source];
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
    content = await response.text();
    filename = md.name;
  }
  if (!content || !filename?.endsWith(".md")) {
    throw new Error("Missing Markdown");
  }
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
  if (
    !(await claim(db, context.teamId, email, target, settings ? null : user))
  ) {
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
