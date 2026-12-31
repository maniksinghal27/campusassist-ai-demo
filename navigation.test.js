import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("student links stay separate from the collapsed demo tools", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const links = (section) =>
    [...section.matchAll(/href="#\/(\w+)"/g)].map((match) => match[1]);
  const sidebar = html.split('<aside id="side">')[1].split("</aside>")[0];
  assert.deepEqual(links(sidebar.split("<details")[0]), [
    "overview", "ticket", "notices", "reminders",
  ]);
  const demo = sidebar.split("<details><summary>Explore the demo</summary>")[1];
  assert.deepEqual(links(demo.split("</details>")[0]), [
    "demo", "simulator", "benchmark", "health", "audit", "plan", "architecture",
  ]);
});
