import { test } from "node:test";
import assert from "node:assert/strict";
import { urlAutorisee } from "../src/liens.js";

test("liens autorisés : services utilisés par les blocs", () => {
  for (const url of [
    "https://www.google.com/calendar/event?eid=abc",
    "https://mail.google.com/mail/u/0/#inbox/t1",
    "https://app.qonto.com",
    "https://pay.qonto.com/invoices/f1",
    "https://www.notion.so/0000abcd",
    "https://app.notion.com/p/abcd",
  ]) assert.equal(urlAutorisee(url), true, url);
});

test("liens refusés : http, javascript, fichiers, faux domaines, n'importe quoi", () => {
  for (const url of [
    "http://www.google.com/calendar",
    "javascript:alert(1)",
    "file:///C:/Windows/System32/calc.exe",
    "https://notion.so.exemple.com/page",
    "https://exemple.com/?u=https://www.google.com",
    "https://google.com.exemple.net",
    "https://fauxqonto.com",
    "https://user:mdp@exemple.com@www.google.com.exemple.org",
    "pas une url",
    "",
    undefined,
    42,
  ]) assert.equal(urlAutorisee(url), false, String(url));
});

test("domaines supplémentaires (ex. Cockpit) acceptés s'ils sont fournis", () => {
  assert.equal(urlAutorisee("https://cockpit.exemple.dev/", ["cockpit.exemple.dev"]), true);
  assert.equal(urlAutorisee("https://autre.exemple.dev/", ["cockpit.exemple.dev"]), false);
});
