import { test } from "node:test";
import assert from "node:assert/strict";
import { seed, apply, intake, campuses } from "./domain.js";
import { checks, experiment, scenarios } from "./simulator.js";
import { comparison } from "./evaluate.js";
import { keywordBaseline, predict } from "./classifier.js";
const ask = (s, text) => intake(s, { text, key: crypto.randomUUID() });
test("each exercise runs independently on either campus", () => {
  for (const campus of campuses) {
    const live = seed(campus);
    const before = structuredClone(live);
    for (const [index, scenario] of scenarios.entries()) {
      const sim = experiment(index, campus);
      for (const step of scenario.steps) sim.advance();
      assert.equal(sim.log.length, scenario.steps.length, scenario.name);
      assert.ok(
        sim.log.every((event) => !event.failed),
        scenario.name,
      );
      assert.equal(
        checks(sim.s).some(([, value]) => value !== 0),
        false,
      );
    }
    assert.deepEqual(live, before);
  }
});
test("the simulator detects broken evidence and ownership", () => {
  const run = experiment(3, "VIT-A");
  run.advance();
  const t = run.s.cases[run.s.selected];
  t.evidence[0].v = 42;
  t.owner = "";
  assert.deepEqual(
    checks(run.s).map(([, count]) => count),
    [1, 0, 0, 0, 1],
  );
  run.advance();
  assert.equal(run.log.at(-1).failed, true);
});
test("only current, in-campus passages are served even after cache corruption", () => {
  const s = seed("VIT-A"),
    q = "Which documents do I need for a scholarship?";
  const t = ask(s, q);
  assert.match(t.answer, /income certificate/);
  Object.values(s.cache)[0].passage = "wrong";
  assert.equal(ask(s, q).answer, t.answer);
  const doc = s.notices.find((n) => n.id === "S1");
  doc.campus = "VIT-B";
  assert.equal(ask(s, q).status, "No current evidence");
  doc.campus = "VIT-A";
  doc.effective = "2027-01-09";
  assert.equal(ask(s, q).status, "No current evidence");
  assert.equal(ask(s, "When do dorm applications open?").owner, "Housing");
  assert.equal(
    ask(s, "What is the deadline to drop a course?").status,
    "No current evidence",
  );
  assert.equal(ask(s, "When is the tuition payment due?").evidence[0].id, "F1");
  assert.equal(
    ask(s, "How do I request a duplicate marksheet?").evidence[0].id,
    "M1",
  );
  assert.equal(ask(s, "How can I correct attendance?").evidence[0].id, "A1");
  assert.equal(
    ask(s, "What paperwork is required for a bus pass?").evidence[0].id,
    "T1",
  );
});
test("revision retires the old answer, conflict keeps both sources, and referral retains them", () => {
  const s = seed("VIT-A");
  const t = ask(s, "What is the last date to register for courses?");
  const run = (action) => apply(s, { action, id: t.id, version: t.version });
  run("first-year");
  const old = t.answer;
  run("revision");
  assert.notEqual(old, t.answer);
  assert.equal(t.evidence[0].v, 2);
  run("conflict");
  assert.equal(t.answer, undefined);
  run("registrar");
  assert.equal(t.owner, "Registration");
  assert.equal(t.evidence.length, 2);
});
test("scorers share safety rules, label vocabulary and evaluation coverage", () => {
  for (const classify of [keywordBaseline, predict]) {
    assert.equal(
      classify("Are my dorm fees eligible for financial aid?").issue,
      "unclear",
    );
    assert.equal(classify("Dorm room assignment").issue, "housing");
    assert.equal(classify("My modules disappeared").issue, "registration");
  }
  assert.equal(predict("How do I change modules?").issue, "unclear");
  const reports = comparison();
  assert.deepEqual(
    reports.map((r) => r.total),
    [60, 60, 24, 24, 12, 12],
  );
  for (const r of reports) {
    assert.equal(r.correct + r.deferred + r.wrongOffice, r.total);
    assert.equal(r.errors.length, r.total - r.correct);
    for (const row of Object.values(r.confusion))
      assert.equal(
        Object.values(row).reduce((a, b) => a + b),
        r.total / 4,
      );
  }
});

test("ordinary current dates and unrelated closing actions stay distinct", () => {
  const s = seed("VIT-A");
  assert.equal(
    ask(s, "When is the current registration deadline?").status,
    "Which cohort applies?",
  );
  assert.equal(
    ask(s, "What is the latest tuition fee deadline?").status,
    "Answered",
  );
  for (const q of [
    "When is hostel rent due?",
    "What is the deadline for room cancellation?",
    "When do bus pass renewals close?",
    "What is the course withdrawal deadline?",
  ]) {
    const t = ask(s, q);
    assert.equal(t.status, "No current evidence", q);
    assert.equal(t.answer, undefined);
  }
});

test("late exceptions and mixed financial cases respect human ownership", () => {
  const s = seed("VIT-A");
  assert.equal(ask(s, "When is the hostel deadline?").status, "Answered");
  for (const text of [
    "I missed the hostel deadline. Can I still apply?",
    "Is housing still accepting applications after the deadline?",
  ]) {
    const t = ask(s, text);
    assert.equal(t.owner, "Housing");
    assert.equal(t.answer, undefined);
  }
  for (const text of [
    "My payment went through but I cannot register",
    "My payment went through but I cannot register?",
    "I paid but can't enrol for classes",
  ]) {
    assert.equal(ask(s, text).owner, "Finance");
  }
  for (const text of [
    "Payment made and registration is not blocked",
    "I cannot register and have not paid",
    "My payment went through and I can register",
    "Can I register before payment?",
  ]) {
    assert.equal(ask(s, text).owner, "General Helpdesk", text);
  }
});

import { readFileSync } from "node:fs";
import { candidates, choose, pageFor } from "./retrieval.js";
test("indexed PDF text and version must agree with the current campus", () => {
  const index = JSON.parse(
    readFileSync(new URL("./assets/passages.json", import.meta.url)),
  );
  for (const campus of campuses) {
    const s = seed(campus);
    for (const notice of s.notices)
      assert.ok(pageFor(index, notice), notice.id);
    const query = "Which documents do I need for a bursary?";
    const docs = candidates(s, query, index);
    assert.deepEqual(
      docs.map((n) => n.id),
      ["S1"],
    );
    assert.equal(choose([{ id: "S1", score: 0.76 }], docs), "S1");
    assert.equal(choose([{ id: "S1", score: 0.21 }], docs), null);
    assert.equal(
      choose(
        [
          { id: "S1", score: 0.76 },
          { id: "T1", score: 0.75 },
        ],
        docs,
      ),
      null,
    );
    for (const q of [
      "Am I eligible for a scholarship?",
      "I missed the hostel deadline",
      "When can I renew a bus pass?",
    ])
      assert.deepEqual(candidates(s, q, index), []);
    const n = s.notices.find((n) => n.id === "S1");
    s.notices.push({ ...n, id: "other", passage: "Conflicting text" });
    assert.deepEqual(candidates(s, query, index), []);
    s.notices.pop();
    n.version++;
    assert.deepEqual(candidates(s, query, index), []);
    n.version--;
    n.campus = "other";
    assert.deepEqual(candidates(s, query, index), []);
  }
});
test("a document outage never substitutes a stale cache entry", () => {
  const s = seed("VIT-A");
  const q = "Which documents do I need for a scholarship?";
  assert.ok(ask(s, q).answer);
  s.switches.documents = true;
  assert.equal(ask(s, q).mode, "Verified snapshot");
  s.notices.find((n) => n.id === "S1").version++;
  assert.equal(ask(s, q).answer, undefined);
});

test("ordinary questions reach evidence before routing, while disputes go to staff", () => {
  const s = seed("VIT-A");
  for (const [text, id] of [
    ["I was marked absent but attended class", "A1"],
    ["I need proof that I paid my tuition", "F2"],
    ["Where can I download my fee receipt?", "F2"],
  ]) {
    const t = ask(s, text);
    assert.equal(t.evidence?.[0]?.id, id);
    apply(s, { action: "review", id: t.id, version: t.version });
    assert.equal(t.owner, t.office);
    assert.equal(t.status, "Awaiting staff review");
    assert.equal(t.evidence[0].id, id);
  }
  assert.equal(
    ask(s, "I paid twice and registration is blocked").owner,
    "Finance",
  );
  assert.equal(ask(s, "Do I qualify for a scholarship?").owner, "Scholarships");
  assert.equal(
    ask(s, "Where can I collect my marksheet?").owner,
    "Examinations",
  );
  assert.ok(!ask(s, "I paid twice and need proof of payment").answer);
});

test("guided outage pauses only the selected handoff until explicit restoration", () => {
  const s = seed("VIT-A"),
    t = ask(s, "I paid but registration is blocked");
  const act = (action) => apply(s, { action, id: t.id, version: t.version });
  act("simulate-transfer");
  assert.equal(t.transfer.stage, "queued");
  assert.equal(s.switches.office, false);
  const other = ask(s, "I paid but registration is blocked");
  apply(s, { action: "transfer", id: other.id, version: other.version });
  assert.equal(other.transfer.stage, "delivered");
  act("restart");
  assert.equal(t.transfer.attempts, 1);
  act("restore-transfer");
  assert.equal(t.owner, "Finance");
  assert.equal(t.transfer.stage, "delivered");
  act("accept");
  assert.equal(t.owner, "Registration");
  assert.equal(t.transfer.stage, "accepted");
});

test("review uses a current campus office and cannot reuse another case's version", () => {
  const s = seed("VIT-A");
  const request = {
    text: "Where can I get another copy of my exam results?",
    key: "r1",
    reviewNotice: "M1",
  };
  const t = intake(s, request);
  assert.equal(t.owner, "Examinations");
  assert.equal(t.status, "Awaiting staff review");
  assert.equal(t.evidence[0].id, "M1");
  const unknown = intake(s, { ...request, key: "r2", reviewNotice: "H0" });
  assert.notEqual(unknown.owner, "Housing");
  const a = ask(s, "When are my fees due?");
  assert.throws(
    () => apply(s, { action: "review", id: a.id, version: a.version - 1 }),
    /changed/,
  );
  assert.equal(a.status, "Answered");
});
