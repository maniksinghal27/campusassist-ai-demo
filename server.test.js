import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { start } from "./server.js";
import { predict } from "./classifier.js";

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "tickets-"));
  let server;
  const close = () => new Promise((resolve) => server.close(resolve));
  async function restart() {
    if (server) await close();
    server = start(join(dir, "test.sqlite"));
    await once(server, "listening");
  }
  await restart();
  t.after(async () => {
    await close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function api(body, campus = "VIT-A", status = 200) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/" + campus,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {},
    );
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data.error));
    return data;
  }
  return { api, restart, url: "http://127.0.0.1:" + server.address().port };
}
const submit = (text, key = crypto.randomUUID()) => ({
  action: "submit",
  key,
  text,
});

test("model identifies paraphrases and defers uncertain or sensitive cases", () => {
  for (const [text, issue] of [
    ["Money taken from my bank account", "payment"],
    ["Can I switch my dorm room?", "housing"],
    ["I want to add a course", "registration"],
    ["Am I eligible for a tuition refund?", "unclear"],
    ["Registration is not blocked but I paid twice", "unclear"],
    ["hello there", "unclear"],
  ])
    assert.equal(predict(text).issue, issue, text);
});

test("parallel receipts, replay, campus separation and disk restart", async (t) => {
  const { api, restart } = await setup(t);
  const request = submit("My tuition was charged twice");
  const [a, b, c] = await Promise.all([
    api(request),
    api(request),
    api(submit("Dorm room")),
  ]);
  assert.equal(a.id, b.id);
  assert.notEqual(a.id, c.id);
  assert.equal(a.owner, "Finance");
  await api({ ...request, text: "Different ticket" }, "VIT-A", 400);
  assert.equal((await api(undefined, "VIT-B")).receipts.length, 0);
  await restart();
  const saved = await api();
  assert.equal(saved.receipts.length, 2);
  assert.deepEqual(saved.cases[a.id], a);
  assert.deepEqual(saved.cases[c.id], c);
  assert.equal(
    saved.audit.filter((row) => row[3] === "Receipt issued").length,
    2,
  );
});

test("queued transfer survives restart and stale acceptance cannot change ownership", async (t) => {
  const { api, restart } = await setup(t);
  const { id, version } = await api(
    submit("Fees paid but registration blocked"),
  );
  await api({ action: "office", value: true });
  await api({ action: "transfer", id, version });
  await restart();
  const read = async () => (await api()).cases[id];
  const queued = await read();
  assert.equal(queued.owner, "Finance");
  assert.equal(queued.transfer.stage, "queued");
  await api({ action: "office", value: false });
  const delivered = await read();
  assert.equal(delivered.transfer.id, queued.transfer.id);
  const accept = { action: "accept", id, version: delivered.version };
  await api({ ...accept, version }, "VIT-A", 400);
  assert.equal((await read()).owner, "Finance");
  await api(accept);
  await api(accept, "VIT-A", 400);
  assert.equal((await read()).owner, "Registration");
  assert.equal(
    (await read()).history.filter((h) => h[1].startsWith("Accepted ")).length,
    1,
  );
});

test("unsupported questions, classifier outage and verified deadline fallback", async (t) => {
  const { api } = await setup(t);
  await api(submit(" ".repeat(3)), "VIT-A", 400);
  await api(submit("x".repeat(1201)), "VIT-A", 400);
  assert.equal((await api()).receipts.length, 0);
  assert.notEqual(
    (await api(submit("When does hostel registration open?"))).status,
    "Answered",
  );
  await api({ action: "ai", value: true });
  assert.equal(
    (await api(submit("My card was charged"))).owner,
    "General Helpdesk",
  );
  const { id, version } = await api(
    submit("What is the last date for course registration?"),
  );
  await api({ action: "first-year", id, version });
  const s = await api();
  assert.equal(s.cases[id].mode, "Verified fallback");
  assert.equal(s.cases[id].evidence[0].id, "N2");
  await api({ action: "conflict" });
  assert.equal((await api()).cases[id].status, "Conflicting notices");
});

test("matching the action precedes caching, even on a warm workspace", async (t) => {
  const { api } = await setup(t);
  const ask = (text) => api(submit(text));
  const good = await ask("When is the hostel application deadline?");
  assert.equal(good.status, "Answered");
  assert.equal(good.evidence[0].id, "H1");
  const cancel = await ask("When is the deadline to cancel my hostel room?");
  assert.equal(cancel.status, "No current evidence");
  assert.equal(cancel.owner, "Housing");
  assert.ok(!cancel.evidence?.length);
  assert.equal(
    (await ask("When is the deadline to cancel course registration?")).owner,
    "Registration",
  );
  assert.equal(
    (await ask("What is the last date for a dorm application?")).mode,
    "Cached answer",
  );
  assert.equal((await api()).hits, 1);
  assert.notEqual(
    (await ask("Am I eligible for a scholarship?")).status,
    "Answered",
  );
  const docs = await ask("Which documents do I need for a scholarship?");
  assert.equal(docs.evidence[0].id, "S1");
  assert.equal(
    (await ask("When does hostel registration open?")).status,
    "No current evidence",
  );
  assert.notEqual(
    (await ask("What are the deadlines for hostel and course registration?"))
      .status,
    "Answered",
  );
});

test("the landing page loads its versioned module and opens without email", async (t) => {
  const { url } = await setup(t);
  const page = await (await fetch(url)).text();
  assert.doesNotMatch(page, /gmail|type="email"/i);
  const script = page.match(/<script type="module" src="([^"]+)"/)[1];
  for (const path of [script, "notices.js", "simulator.js", "evaluate.js"]) {
    const response = await fetch(new URL(path, url));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /javascript/);
  }
});

test("PDF results stay outside the ticket form and link to the indexed page", async (t) => {
  const { url } = await setup(t);
  const page = await (await fetch(url)).text();
  const intake = page.split('<form id="intake">')[1].split("</form>")[0];
  assert.match(intake, /id="pdfSearch" type="button"/);
  assert.doesNotMatch(intake, /id="matches"/);
  assert.match(page, /<\/form>\s*<div id="matches"/);
  const index = await (await fetch(new URL("assets/passages.json", url))).json();
  assert.equal(index["VIT-A/S1/1"].page, 7);
  const pdf = await fetch(new URL("assets/VIT-A.pdf", url));
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(), "%PDF-");
});
