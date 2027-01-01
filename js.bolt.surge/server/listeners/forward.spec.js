import assert from "node:assert/strict";
import { test } from "node:test";
import { forward } from "../lib/forward.js";
import { registerActions } from "./actions/index.js";
import { registerViews } from "./views/index.js";

function setup() {
  const sent = [],
    notes = [],
    views = [],
    handlers = {};
  const context = { teamId: "T", botUserId: "B", botToken: "test" };
  const body = {
    user: { id: "U" },
    channel: { id: "CA" },
    message: { thread_ts: "1", files: [{ id: "FM" }] },
  };
  const db = { query: async () => [{ id: 1 }] };
  const client = {
    conversations: {
      info: async ({ channel }) => ({
        channel: {
          id: channel,
          is_member: true,
          is_channel: true,
          is_shared: false,
          is_private: false,
        },
      }),
      members: async () => ({ members: ["U"] }),
    },
    files: {
      info: async () => ({
        file: {
          id: "FM",
          user: "B",
          name: "Mail.md",
          shares: { public: { CA: [{ thread_ts: "1" }] } },
          url_private_download:
            "https://files.slack.com/files-pri/T-FM/download/mail.md",
        },
      }),
    },
    filesUploadV2: async (args) => {
      sent.push(args);
      return { ok: true };
    },
    views: { open: async (args) => views.push(args.view) },
    chat: {
      postMessage: async (args) => notes.push(args),
      postEphemeral: async (args) => notes.push(args),
    },
  };
  const add = (id, fn) => {
    handlers[id] = fn;
  };
  const options = { db, download: async () => new Response("# Converted") };
  registerActions({ action: add }, options);
  registerViews({ view: add }, options);
  return {
    client,
    context,
    body,
    db,
    sent,
    notes,
    views,
    handlers,
    ack: async () => {},
    logger: { warn: () => {} },
    source: "CA",
    target: "CB",
    user: "U",
    email: "F1",
    thread: "1",
    content: "# Converted",
    filename: "Mail.md",
  };
}
test("forward", async () => {
  const x = setup();
  await forward(x);
  assert.deepEqual(x.sent, [
    { channel_id: "CB", filename: "Mail.md", content: "# Converted" },
  ]);
  assert.equal(x.notes[0].thread_ts, "1");
});
test("duplicate", async () => {
  const x = setup();
  const settings = { id: 1, owner: "U", rules: [] };
  x.db.query = async (sql) => (sql[0].includes("INSERT") ? [] : [settings]);
  await forward({ ...x, settings });
  assert.equal(x.sent.length, 0);
});
test("removed", async () => {
  const x = setup();
  x.client.conversations.info = async () => ({});
  await assert.rejects(forward(x));
  assert.equal(x.sent.length, 0);
});
test("manual", async () => {
  const x = setup();
  await x.handlers.forward_mail({
    ...x,
    action: {
      value: JSON.stringify({ email: "F1", source: "CA", target: "CB" }),
    },
  });
  const view = x.views[0];
  assert.equal(view.blocks.at(-1).element.initial_conversation, "CB");
  assert.equal(x.sent.length, 0);
  await x.handlers.forward_submit({
    ...x,
    view: {
      ...view,
      state: {
        values: { destination: { channel: { selected_conversation: "CC" } } },
      },
    },
  });
  assert.deepEqual(x.sent, [
    { channel_id: "CC", filename: "Mail.md", content: "# Converted" },
  ]);
});
test("stamps", async () => {
  for (const settings of [undefined, { id: 1, owner: "U", rules: [] }]) {
    const x = setup();
    const writes = [];
    x.db.query = async (sql, ...values) => {
      if (sql[0].includes("INSERT")) {
        writes.push([sql.join("?"), values]);
        return [{ id: 1 }];
      }
      return [settings];
    };
    await forward({ ...x, settings });
    assert.equal(writes.length, 1);
    assert.match(writes[0][0], /'forwarded'/);
    assert.deepEqual(writes[0][1], ["T", settings ? null : "U", "F1"]);
  }
});
test("source", async () => {
  const x = setup();
  const info = x.client.files.info;
  x.client.files.info = async () => {
    const result = await info();
    result.file.user = "other";
    return result;
  };
  await assert.rejects(
    forward({ ...x, file: "FM", content: undefined, filename: undefined }),
    /Invalid source/,
  );
  assert.equal(x.sent.length, 0);
});
