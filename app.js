"use strict";

const byId = id => document.getElementById(id);
const message = byId("message");
const target = byId("target");
const editor = byId("editor");
const entry = byId("entry");
const nickname = byId("nickname");
const address = byId("address");
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;
const storageKey = "se-plushie-hub.v1";
const limit = message.maxLength;
let listening = null;
let speaking = null;
let destinations = [];
let selected = -1;

function say(text) {
  byId("status").textContent = text;
}

function validDestination(item) {
  if (!item || typeof item.name !== "string" || !item.name.trim() ||
      item.name.length > nickname.maxLength || typeof item.email !== "string" ||
      item.email.length > address.maxLength || /[\s]/.test(item.email)) return false;
  const field = document.createElement("input");
  field.type = "email";
  field.value = item.email;
  return field.validity.valid;
}

function readSaved() {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (!saved) return { items: [], index: -1 };
  if (!Array.isArray(saved.items) || !saved.items.every(validDestination)) {
    throw new Error("Invalid destinations");
  }
  return saved;
}

function useSaved({ items, index }) {
  destinations = items;
  selected = Number.isInteger(index) && items[index] ? index : -1;
}

function load() {
  try {
    useSaved(readSaved());
  } catch {
    say("宛先を読み込めません。コピーは使えます。");
  }
}

function save(items, index) {
  try {
    const saved = readSaved();
    if (JSON.stringify(saved.items) !== JSON.stringify(destinations)) {
      useSaved(saved);
      return "changed";
    }
    localStorage.setItem(storageKey, JSON.stringify({ items, index }));
    useSaved({ items, index });
    return "saved";
  } catch {
    return "unavailable";
  }
}

function fillOptions(select, first) {
  select.options.length = 0;
  select.add(new Option(first, "-1"));
  destinations.forEach(({ name }, index) => select.add(new Option(name, String(index))));
  select.value = String(selected);
}

function renderActions() {
  const empty = !message.value.trim();
  byId("copy").disabled = empty || !!listening;
  byId("read").disabled = empty || !!listening || !synth || !window.SpeechSynthesisUtterance;
  byId("clear").hidden = !message.value;
  byId("mail").hidden = !destinations[selected]?.email;
  byId("mail").disabled = empty || !!listening;
  byId("action").textContent = listening ? "止める" : Recognition ? "話す" : "文字入力";
  byId("talk").classList.toggle("busy", !!listening);
}

target.onchange = () => {
  const index = Number(target.value);
  const result = save(destinations, index);
  if (result === "changed") {
    fillOptions(target, "コピーのみ");
    say("宛先一覧を更新しました。選び直してください。");
  } else if (result === "unavailable") {
    selected = index;
    say("切り替えましたが、保存できませんでした。");
  } else {
    say(destinations[index]?.email ? "メール下書きが使えます" : "コピーして貼り付けてね");
  }
  renderActions();
};

function editEntry() {
  const item = destinations[Number(entry.value)];
  nickname.value = item?.name || "";
  address.value = item?.email || "";
  byId("remove").hidden = !item;
  byId("error").textContent = "";
}

function showEditor(open) {
  stopListening();
  stopReading();
  editor.hidden = !open;
  byId("home").hidden = open;
  byId("settings").lastChild.textContent = open ? "戻る" : "宛先設定";
  if (open) {
    fillOptions(entry, "＋ 新しく追加");
    editEntry();
  } else {
    fillOptions(target, "コピーのみ");
    renderActions();
  }
}

byId("settings").onclick = () => showEditor(editor.hidden);
entry.onchange = editEntry;

function commit(items, index, feedback) {
  const result = save(items, index);
  if (result === "changed") {
    fillOptions(entry, "＋ 新しく追加");
    entry.value = "-1";
    byId("remove").hidden = true;
    byId("error").textContent = "宛先一覧を更新しました。編集する宛先を選び直してください。";
    return;
  }
  if (result === "unavailable") {
    byId("error").textContent = "保存できません。ブラウザの保存設定をご確認ください。";
    return;
  }
  showEditor(false);
  say(feedback);
}

editor.onsubmit = event => {
  event.preventDefault();
  const item = { name: nickname.value.trim(), email: address.value.trim() };
  const index = Number(entry.value);
  if (!validDestination(item)) {
    byId("error").textContent = "表示名とメールアドレスを確認してください。";
    return;
  }
  if (item.name === "コピーのみ" || destinations.some((d, i) => i !== index && d.name === item.name)) {
    byId("error").textContent = "別の表示名を使ってください。";
    return;
  }
  const items = destinations.slice();
  const next = index < 0 ? items.length : index;
  items[next] = item;
  commit(items, next, "宛先を保存したよ");
};

byId("remove").onclick = () => {
  const index = Number(entry.value);
  if (confirm("この宛先を削除しますか？")) {
    commit(destinations.filter((_, i) => i !== index), -1, "宛先を削除しました");
  }
};

function stopListening() {
  if (!listening) return;
  const recognition = listening;
  listening = null;
  clearTimeout(recognition.timeout);
  recognition.onresult = recognition.onend = recognition.onerror = null;
  try { recognition.abort(); } catch { /* Already stopped. */ }
  renderActions();
}

function typeInstead() {
  stopListening();
  say("文字で入力してね");
  message.focus();
}

byId("talk").onclick = () => {
  stopReading();
  if (listening) {
    try { listening.stop(); } catch { typeInstead(); }
    return;
  }
  if (!Recognition) return typeInstead();
  if (message.value.length >= limit) {
    say("500文字までだよ");
    return;
  }
  try {
    const recognition = new Recognition();
    listening = recognition;
    recognition.lang = "ja-JP";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = event => {
      const text = event.results[0]?.[0]?.transcript.trim();
      if (!text) return typeInstead();
      const next = message.value + text;
      message.value = next.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "");
      stopListening();
      say(next.length > limit ? "500文字まで入れたよ" : "これで合ってる？");
    };
    recognition.onerror = recognition.onend = typeInstead;
    recognition.timeout = setTimeout(typeInstead, 20000);
    say("聞いてるよ…");
    renderActions();
    recognition.start();
  } catch {
    typeInstead();
  }
};

function stopReading() {
  if (!speaking) return;
  speaking.onend = speaking.onerror = null;
  speaking = null;
  synth.cancel();
  byId("read").lastChild.textContent = "読み上げ";
}

byId("read").onclick = () => {
  if (speaking) {
    stopReading();
    say("止めたよ");
    return;
  }
  try {
    speaking = new SpeechSynthesisUtterance(message.value);
    speaking.lang = "ja-JP";
    speaking.onend = () => {
      stopReading();
      say("読み終えたよ");
    };
    speaking.onerror = () => {
      stopReading();
      say("読み上げできませんでした");
    };
    byId("read").lastChild.textContent = "停止";
    say("読んでるよ…");
    synth.speak(speaking);
  } catch {
    stopReading();
    say("読み上げできませんでした");
  }
};

message.oninput = () => {
  stopListening();
  stopReading();
  renderActions();
  say(message.value.length === limit ? "500文字までだよ" : "今日は何を話す？");
};

byId("clear").onclick = () => {
  message.value = "";
  message.oninput();
  message.focus();
};

byId("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(message.value);
    say("コピーしたよ");
  } catch {
    message.focus();
    message.select();
    say("選択した文を手動でコピーしてね");
  }
};

byId("mail").onclick = () => {
  const email = destinations[selected]?.email;
  if (!email) return;
  stopReading();
  const recipient = encodeURIComponent(email).replace("%40", "@");
  const body = encodeURIComponent(message.value.replace(/\n/g, "\r\n"));
  say("メールアプリで確認して送信してね");
  location.href = "mailto:" + recipient + "?body=" + body;
};

window.addEventListener("pagehide", () => {
  stopListening();
  stopReading();
});

load();
fillOptions(target, "コピーのみ");
renderActions();
