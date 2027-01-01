import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("student navigation has a direct supervisor link and no demo menu", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const links = (section) =>
    [...section.matchAll(/href="#\/(\w+)"/g)].map((match) => match[1]);
  const sidebar = html.split('<aside id="side">')[1].split("</aside>")[0];
  assert.deepEqual(links(sidebar), [
    "overview", "ticket", "notices", "reminders",
  ]);
  assert.match(html, /id="workspaceLink" href="#\/supervisor"/);
  assert.doesNotMatch(sidebar, /<details|Explore the demo/);
});
