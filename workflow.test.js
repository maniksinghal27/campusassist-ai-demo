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
    [60, 60, 24, 24],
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
