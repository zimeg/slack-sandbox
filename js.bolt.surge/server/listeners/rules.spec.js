import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { createClient, createDb, createLogger } from "./__stubs__.js";
import { registerActions } from "./actions/index.js";
import { registerViews } from "./views/index.js";

function setup(rules = [], owner = "U1") {
  const handlers = {};
  const register = (id, fn) => {
    handlers[id] = fn;
  };
  const previous = { id: 1, owner, rules };
  const db = createDb();
  const args = {
    client: createClient(),
    context: { teamId: "T1", botUserId: "B1" },
    logger: createLogger(),
    body: { user: { id: "U1" }, trigger_id: "trigger" },
    ack: mock.fn(),
  };
  const saveRules = mock.fn(async () => true);
  const checkChannels = mock.fn(async () => {});
  const options = {
    db,
    loadRules: async () => {
      assert.equal(args.ack.mock.callCount(), 1);
      return previous;
    },
    saveRules,
    checkChannels,
  };
  registerActions({ action: register }, options);
  registerViews({ view: register }, options);
  return { handlers, args, previous, db, saveRules, checkChannels };
}

const rule = {
  source: "C1",
  target: "C2",
  sender: "a@example.org",
  interest: "",
  mode: "suggest",
};
function submit({ args, handlers }, changes = {}) {
  const { source, target, sender, interest, mode } = { ...rule, ...changes };
  args.view = {
    state: {
      values: {
        source: { source: { selected_conversation: source } },
        target: { target: { selected_conversation: target } },
        sender: { sender: { value: sender } },
        interest: { interest: { value: interest } },
        mode: { mode: { selected_option: { value: mode } } },
      },
    },
  };
  return handlers.save_rule(args);
}
it("checks channels, saves normalized criteria by CAS and refreshes Home", async () => {
  const s = setup();
  await submit(s, { sender: " A@EXAMPLE.org ", interest: null });
  assert.deepEqual(s.checkChannels.mock.calls[0].arguments, [
    s.args.client,
    "C1",
    "C2",
    "U1",
  ]);
  const call = s.saveRules.mock.calls[0].arguments;
  assert.equal(call[2], s.previous);
  assert.deepEqual(call, [s.db, s.args.context, s.previous, [rule]]);
  assert.equal(s.args.client.calls[0].method, "views.publish");
});
it("returns inline errors before I/O for invalid rules", async () => {
  for (const changes of [
    { sender: " " },
    { sender: "*@example.org" },
    { sender: "a@b.io,c@d.io", interest: "news" },
    { sender: "not an email" },
    { mode: "other" },
    { target: "C1" },
  ]) {
    const s = setup();
    await submit(s, changes);
    assert.equal(
      s.args.ack.mock.calls[0].arguments[0]?.response_action,
      "errors",
    );
    assert.equal(s.checkChannels.mock.callCount(), 0);
  }
});
it("blocks nonowners, a thirteenth rule and unsafe channels", async () => {
  const unsafe = setup();
  unsafe.checkChannels.mock.mockImplementation(async () => {
    throw Error("private");
  });
  for (const s of [setup([], "other"), setup(Array(12).fill(rule)), unsafe]) {
    await submit(s);
    assert.equal(s.saveRules.mock.callCount(), 0);
  }
  assert.match(JSON.stringify(unsafe.args.client.calls), /channel/i);
});
it("removes only the displayed rule, refreshing on a conflict or stale click", async () => {
  const other = { ...rule, target: "C3" };
  const s = setup([rule, other]);
  s.saveRules.mock.mockImplementation(async () => false);
  await submit(s, { sender: "", interest: " news ", mode: "auto" });
  assert.deepEqual(s.saveRules.mock.calls[0].arguments[3][2], {
    ...rule,
    sender: "",
    interest: "news",
    mode: "auto",
  });
  const home = s.args.client.calls[0].args.view;
  const action = home.blocks.find(
    (b) => b.accessory?.action_id === "remove_rule",
  ).accessory;
  for (const [rules, owner, count] of [
    [[rule, other], "U1", 1],
    [[other], "U1", 0],
    [[rule], "other", 0],
  ]) {
    const t = setup(rules, owner);
    await t.handlers.remove_rule({ ...t.args, action });
    assert.equal(t.saveRules.mock.callCount(), count);
    if (count) {
      assert.deepEqual(t.saveRules.mock.calls[0].arguments[3], [other]);
    }
    if (owner === "U1") {
      assert.equal(t.args.client.calls[0].method, "views.publish");
    }
  }
  assert.match(JSON.stringify(home), /changed/i);
});
it("opens a suggest-first modal with an auto warning only for the installer", async () => {
  for (const owner of ["U1", "other"]) {
    const { handlers, args } = setup([], owner);
    await handlers.add_rule(args);
    if (owner !== "U1") {
      assert.equal(args.client.calls.length, 0);
      continue;
    }
    const { trigger_id, view } = args.client.calls[0].args;
    assert.equal(trigger_id, "trigger");
    assert.equal(
      view.blocks.find((b) => b.block_id === "mode").element.initial_option
        .value,
      "suggest",
    );
    assert.match(JSON.stringify(view.blocks), /Auto.*AI.*cop/i);
  }
});
