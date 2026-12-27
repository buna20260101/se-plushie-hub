import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("./app.js", import.meta.url), "utf8");

function openApp(storage = new Map(), overrides = {}) {
  const ui = {};
  const page = {
    document: {
      getElementById(id) {
        return ui[id] ??= {
          hidden: id === "editor", value: "", maxLength: 500, lastChild: {}, classList: { toggle() {} },
          focus() { this.focused = true; },
          select() { this.selected = true; },
          options: [], add(option) { this.options.push(option); }
        };
      },
      createElement: () => ({ validity: { valid: true } })
    },
    Option: class {
      constructor(text, value) { Object.assign(this, { text, value }); }
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    },
    location: {}, navigator: {}, confirm: () => true, addEventListener() {},
    setTimeout, clearTimeout, ...overrides
  };
  page.window = page;
  runInNewContext(source, page);
  return { ui, page };
}

function add(ui, name, email) {
  ui.settings.onclick();
  ui.entry.value = "-1";
  ui.entry.onchange();
  ui.nickname.value = name;
  ui.address.value = email;
  ui.editor.onsubmit({ preventDefault() {} });
}

test("copy-only default, manual input and clipboard fallback", async () => {
  const { ui } = openApp();
  assert.equal(ui.mail.hidden, true);
  assert.equal(ui.target.options.length, 1);
  ui.talk.onclick();
  assert.ok(ui.message.focused);
  ui.message.value = "メモ";
  ui.message.oninput();
  await ui.copy.onclick();
  assert.ok(ui.message.selected);
});

test("save, switch, reload, draft and delete without storing text", () => {
  const storage = new Map();
  const { ui } = openApp(storage);
  ui.message.value = "非保存";
  add(ui, "Muse", "muse@example.com");
  add(ui, "CUE", "cue@example.com");
  ui.target.value = "0";
  ui.target.onchange();
  assert.ok(![...storage.values()][0].includes("非保存"));
  const { ui: next, page } = openApp(storage);
  assert.equal(next.target.value, "0");
  next.message.value = "声&?\n#";
  next.message.oninput();
  next.mail.onclick();
  assert.equal(page.location.href, "mailto:muse@example.com?body=%E5%A3%B0%26%3F%0D%0A%23");
  next.settings.onclick();
  next.remove.onclick();
  assert.deepEqual(openApp(storage).ui.target.options.map(o => o.text), ["コピーのみ", "CUE"]);
});

test("storage failure keeps editor open and existing destination unchanged", () => {
  const { ui } = openApp(new Map(), { localStorage: null });
  add(ui, "Muse", "muse@example.com");
  assert.equal(ui.editor.hidden, false);
  assert.match(ui.error.textContent, /保存できません/);
  assert.equal(ui.mail.hidden, true);
});

test("recognition appends once and denial preserves manual edits", () => {
  let current;
  class Recognition {
    start() { current = this; }
    abort() {}
  }
  const { ui } = openApp(new Map(), { webkitSpeechRecognition: Recognition });
  ui.message.value = "朝";
  ui.talk.onclick();
  assert.equal(current.lang, "ja-JP");
  current.onresult({ results: [[{ transcript: "です" }]] });
  assert.equal(ui.message.value, "朝です");
  ui.talk.onclick();
  current.onerror();
  assert.ok(ui.message.focused);
  assert.equal(ui.message.value, "朝です");
  assert.equal(ui.action.textContent, "話す");
});

test("a stale tab refreshes destinations without losing the message", () => {
  const storage = new Map();
  const { ui } = openApp(storage);
  add(ui, "Muse", "muse@example.com");
  const stale = openApp(storage).ui;
  add(ui, "CUE", "cue@example.com");
  stale.message.value = "編集中";
  stale.target.value = "-1";
  stale.target.onchange();
  assert.match(stale.status.textContent, /選び直し/);
  assert.equal(stale.message.value, "編集中");
  assert.equal(stale.target.options.at(-1).text, "CUE");
  assert.equal(stale.target.value, "1");
  assert.equal(openApp(storage).ui.target.options.length, 3);
});

test("reserved mailto punctuation in the local part is encoded", () => {
  const { ui, page } = openApp();
  add(ui, "Memo", "memo#?%@example.com");
  ui.message.value = "ok";
  ui.message.oninput();
  ui.mail.onclick();
  assert.equal(page.location.href, "mailto:memo%23%3F%25@example.com?body=ok");
});
