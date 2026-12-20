import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "./decide.js";

const exact = {
  source: "in",
  target: "private-channel",
  mode: "auto",
  sender: "a@example.org",
  interest: "",
};
const soft = { ...exact, sender: "", interest: "release notes" };
const file = {
  from: [{ address: "other@example.org" }, { address: "A@Example.org" }],
};

test("exact auto wins over suggestions and interests without generation", async (t) => {
  const generate = t.mock.fn();
  const result = await decide({
    rules: [soft, { ...exact, mode: "suggest" }, exact],
    file,
    generate,
  });
  assert.equal(result.rule, exact);
  assert.equal(result.automatic, true);
  assert.equal(generate.mock.callCount(), 0);
});

test("conflicting exact auto destinations only suggest", async () => {
  const result = await decide({
    rules: [exact, { ...exact, target: "second" }],
    file,
  });
  assert.equal(result.rule, exact);
  assert.equal(result.automatic, false);
});

test("no address from names, substrings or body; empty rules never match", async (t) => {
  const generate = t.mock.fn();
  const result = await decide({
    rules: [
      exact,
      { ...soft, sender: exact.sender },
      { ...soft, interest: "" },
    ],
    file: { from: [{ name: exact.sender, address: `x${exact.sender}` }] },
    content: exact.sender,
    generate,
  });
  assert.equal(result, null);
  assert.equal(generate.mock.callCount(), 0);
});

const clear = { index: 1, status: "clear" };
const reply = (value) => async () => ({ text: JSON.stringify(value) });
const input = {
  rules: [soft],
  file,
  content: "New release",
  model: "test-model",
};

test("one bounded call for eligible interests only; index maps to original rule", async (t) => {
  const generate = t.mock.fn(reply(clear));
  const selected = { ...soft, interest: "updates", sender: exact.sender };
  const result = await decide({
    ...input,
    rules: [
      soft,
      { ...soft, sender: "x@example.org", interest: "excluded" },
      selected,
    ],
    generate,
    content: "x".repeat(50000),
  });
  assert.equal(generate.mock.callCount(), 1);
  const [options] = generate.mock.calls[0].arguments;
  assert.equal(options.model, input.model);
  assert.equal(options.maxRetries, 0);
  assert.ok(options.abortSignal && options.maxOutputTokens <= 128);
  assert.ok(options.prompt.length < 16000);
  assert.match(options.prompt, /release notes/);
  assert.match(options.prompt, /updates/);
  assert.doesNotMatch(options.prompt, /excluded|private-channel/);
  assert.equal(result.rule, selected);
  assert.equal(result.automatic, false);
});

test("clear interest matches require the full subject for automatic delivery", async () => {
  const generate = reply({ index: 0, status: "clear" });
  const content = "x".repeat(8000);
  const subject = "x".repeat(300);
  const result = await decide({
    ...input,
    generate,
    content,
    file: { subject },
  });
  assert.equal(result.automatic, true);
  const truncated = await decide({
    ...input,
    generate,
    content,
    file: { subject: `${subject}!` },
  });
  assert.deepEqual(truncated, { rule: soft, automatic: false });
});

test("only clear auto matches can be automatic", async () => {
  for (const status of ["ambiguous", "uncertain", "sensitive", "clear"]) {
    const rule = status === "clear" ? { ...soft, mode: "suggest" } : soft;
    const result = await decide({
      ...input,
      rules: [rule],
      generate: reply({ index: 0, status }),
    });
    assert.equal(result.rule, rule);
    assert.equal(result.automatic, false);
  }
});

test("abstains on malformed output, invented destinations, no match and errors", async () => {
  for (const generate of [
    reply({ ...clear, index: 0, target: "outside" }),
    reply(clear),
    reply({ ...clear, index: "0" }),
    reply({ index: 0, status: "auto" }),
    reply(null),
    async () => ({ text: "not JSON" }),
    async () => {
      throw Error("offline");
    },
  ]) {
    assert.equal(await decide({ ...input, generate }), null);
  }
});

test("aborts and abstains even if generation ignores cancellation", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const generate = t.mock.fn(() => new Promise(() => {}));
  const pending = decide({ ...input, generate });
  t.mock.timers.tick(5000);
  assert.ok(generate.mock.calls[0].arguments[0].abortSignal.aborted);
  assert.equal(await pending, null);
});
