import Store from "./oauth/store.js";

test("reinstall", async () => {
  let statement;
  const store = new Store({
    query: async (s) => {
      statement = s.join("?");
    },
  });
  await store.update({ team: { id: "T" }, user: { id: "U" } });
  assert.match(statement, /enterprise_id IS NOT DISTINCT FROM/);
  assert.match(statement, /rules = CASE WHEN user_id/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkChannels, loadRules, saveRules } from "./routes.js";

test("membership", async () => {
  const client = {
    conversations: {
      info: async ({ channel }) => ({
        channel: {
          id: channel,
          is_channel: true,
          is_member: true,
          is_private: false,
          is_shared: false,
          ...override[channel],
        },
      }),
      members: async ({ cursor }) =>
        cursor
          ? { members: ["U"] }
          : { members: [], response_metadata: { next_cursor: "more" } },
    },
  };
  const override = {};
  const check = () => checkChannels(client, "CA", "CB", "U");
  await check();
  for (const field of [
    { is_member: false },
    { is_shared: true },
    { is_archived: true },
    { is_mpim: true },
    { is_private: undefined },
  ]) {
    override.CB = field;
    await assert.rejects(check);
  }
  override.CB = {};
  override.CA = { is_private: true };
  await assert.rejects(check);
  override.CB = { is_private: true };
  await check();
  await assert.rejects(checkChannels(client, "CA", "CB", "UX"));
  await assert.rejects(checkChannels(client, "CA", "CA", "U"));
});
test("scope", async () => {
  const context = { teamId: "T", botUserId: "B" };
  const db = {
    query: async (_sql, ...args) => {
      assert.ok(args.includes("T") && args.includes("B"));
      return [{ owner: "U", id: 1, rules: [] }];
    },
  };
  assert.equal(
    await loadRules(db, { ...context, isEnterpriseInstall: true }),
    null,
  );
  const previous = await loadRules(db, context);
  assert.equal(previous.owner, "U");
  assert.ok(await saveRules(db, context, previous, []));
  assert.equal(
    await saveRules({ query: async () => [] }, context, previous, []),
    false,
  );
});
