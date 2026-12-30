import { predict } from "./classifier.js";
import { day, resolveQuestion, supplement } from "./notices.js";
const now = Date.now;
export const campuses = ["VIT-A", "VIT-B"],
  people = [
    ["Mira", "first-year"],
    ["Dev", "returning"],
    ["Isha", "first-year"],
  ];
function notice(c, id, audience, date, topic = "registration") {
  return {
    id,
    campus: c,
    title:
      topic === "registration"
        ? "Course registration deadline"
        : "Hostel application window",
    office: topic === "registration" ? "Registrar" : "Housing",
    audience,
    date,
    topic,
    effective: id === "N2" ? "2027-01-06" : "2027-01-01",
    validUntil: "2027-01-31",
    version: 1,
    passage: passage(topic, audience, date),
    detail:
      topic === "registration"
        ? "Use Academics → Registration to submit your course choices. Check the cohort before relying on a deadline."
        : "Submit a new application through Housing. This window does not cover cancellations or renewals.",
  };
}
function passage(topic, cohort, date) {
  return (
    (topic === "registration" ? "Course registration" : "Hostel applications") +
    " for " +
    cohort +
    " students " +
    (topic === "registration" ? "closes" : "close") +
    " on " +
    Number(date.slice(-2)) +
    " January 2027."
  );
}
export function seed(c) {
  let n = c === "VIT-A" ? 10 : 14;
  return supplement({
    campus: c,
    notices: [
      notice(c, "N1", "returning", "2027-01-" + n),
      notice(c, "N2", "first-year", "2027-01-" + (n + 2)),
      notice(c, "H1", "all", "2027-01-10", "hostel"),
    ],
    route: {
      payment: "Finance",
      registration: "Registration",
      housing: "Housing",
      unclear: "General Helpdesk",
    },
    cases: {},
    receipts: [],
    audit: [],
    cache: {},
    selected: "",
    switches: { ai: false, office: false },
    students: people.map(([name, cohort], i) => ({
      name,
      cohort,
      opt: i !== 2,
      topics: [i === 1 ? "registration" : "hostel"],
    })),
    student: 0,
    suggestions: null,
    hits: 0,
    calls: 0,
    seq: 0,
  });
}
function audit(s, action, id = "", who = s.actor) {
  s.audit.push([now(), s.campus, who, action, id]);
}
function history(s, t, msg, who = s.actor) {
  t.history.push([now(), msg]);
  t.version++;
  audit(s, msg, t.id, who);
}
function allocate(s, text, channel) {
  const id = "C-" + String(++s.seq).padStart(3, "0");
  let t = {
    id,
    campus: s.campus,
    text,
    issue: "intake",
    owner: "General Helpdesk",
    status: "Received",
    next: "Review request",
    version: 1,
    history: [[now(), "Request saved"]],
    channel,
    student: s.student,
  };
  s.cases[id] = t;
  s.receipts.push(id);
  return t;
}
function route(s, t, issue) {
  t.issue = issue;
  t.owner = s.route[s.switches.ai ? "unclear" : issue];
  t.status =
    t.owner === "Finance"
      ? "student claim pending Finance verification"
      : "Awaiting staff review";
  t.next =
    t.owner === "Finance"
      ? "Verify reported payment"
      : "Review the original request";
  history(s, t, "Assigned to " + t.owner);
}

export function intake(s, request) {
  const { text, channel = "web", key } = request;
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 1200 ||
    !["web", "counter", "email", "WhatsApp"].includes(channel) ||
    typeof key !== "string" ||
    !/^[-a-zA-Z0-9]{1,80}$/.test(key)
  )
    throw Error("Invalid request");
  const t = allocate(s, text.trim(), channel);
  t.key = key;
  audit(s, "Receipt issued", t.id);
  const match = resolveQuestion(t.text);
  if (request.reviewNotice && !match) {
    const source = s.notices.find(
      (n) =>
        n.id === request.reviewNotice &&
        n.campus === s.campus &&
        n.audience === "all" &&
        n.effective <= day &&
        n.validUntil >= day,
    );
    if (source) {
      t.owner = source.office;
      t.issue = "review";
      t.evidence = [{ id: source.id, v: source.version }];
      t.status = "Awaiting staff review";
      t.next = "Staff will review the question and the suggested notice.";
      history(s, t, "Student requested review by " + t.owner);
      return t;
    }
  }
  if (match) {
    supplement(s);
    t.office = match.office;
    if (!match.topic) {
      refer(s, t, match.reason);
      return t;
    }
    t.topic = match.topic;
    t.issue = "information";
    const student = s.students[s.student];
    if (!student.topics.includes(t.topic)) student.topics.push(t.topic);
    if (t.topic === "registration") {
      t.status = "Which cohort applies?";
      t.next = "Choose your cohort";
      history(s, t, "Requested cohort");
    } else answer(s, t, "all");
  } else {
    if (!s.switches.ai) {
      s.calls++;
      t.prediction = predict(text);
    }
    route(s, t, t.prediction?.issue ?? "unclear");
  }
  return t;
}
function refer(s, t, reason) {
  t.status = "No current evidence";
  t.issue = "review";
  t.owner = t.office || "General Helpdesk";
  t.next = reason;
  t.mode = "";
  t.evidence = [];
  history(s, t, t.status + " · Routed to " + t.owner);
}
function eligible(s, t, cohort) {
  return s.notices.filter(
    (n) =>
      n.campus === s.campus &&
      n.topic === t.topic &&
      (n.audience === cohort || n.audience === "all") &&
      n.effective <= day &&
      n.validUntil >= day,
  );
}
function answer(s, t, cohort) {
  let docs = eligible(s, t, cohort);
  t.cohort = cohort;
  t.issue = "information";
  t.owner = "General Helpdesk";
  t.evidence = docs.map((n) => ({ id: n.id, v: n.version }));
  t.mode = "";
  delete t.answer;
  if (!docs.length) {
    const expired = s.notices.some(
      (n) => n.campus === s.campus && n.topic === t.topic && n.validUntil < day,
    );
    return refer(
      s,
      t,
      expired
        ? "The matching notice has expired. Staff will confirm the current policy."
        : "No current notice matches this request. Staff will review it.",
    );
  }
  if (new Set(docs.map((n) => n.passage)).size > 1) {
    t.status = "Conflicting notices";
    t.next = "Send to registrar";
    history(s, t, t.status);
    return;
  }
  let cacheKey = JSON.stringify([
    t.topic,
    cohort,
    docs.map((n) => [n.id, n.version]),
  ]);
  let hit = s.cache[cacheKey];
  if (hit && (hit.campus !== s.campus || hit.passage !== docs[0].passage))
    hit = null;
  // During a source outage only a previously verified, still-current
  // snapshot may be reused. Never turn a cold lookup into an answer.
  if (s.switches.documents && !hit)
    return refer(
      s,
      t,
      "Document service unavailable. Staff will verify the notice.",
    );
  if (hit) s.hits++;
  t.answer = hit?.passage ?? docs[0].passage;
  if (Object.keys(s.cache).length >= 256)
    delete s.cache[Object.keys(s.cache)[0]];
  s.cache[cacheKey] = {
    campus: s.campus,
    refs: t.evidence,
    date: docs[0].date,
    passage: t.answer,
  };
  t.mode = s.switches.documents
    ? "Verified snapshot"
    : s.switches.ai
      ? "Verified fallback"
      : hit
        ? "Cached answer"
        : "Verified answer";
  t.status = "Answered";
  t.next = "Read the supporting notice";
  history(
    s,
    t,
    t.mode +
      " · " +
      cohort +
      " · " +
      docs.map((n) => n.id + " v" + n.version).join(", "),
  );
}
function revise(s, conflict) {
  let n = s.notices.find((n) => n.id === "N2");
  if (conflict) {
    if (s.notices.some((n) => n.id === "N3")) return;
    s.notices.push(notice(s.campus, "N3", "first-year", "2027-01-25"));
  } else {
    n.version++;
    n.effective = day;
    n.date = "2027-01-" + String(10 + ((Number(n.date.slice(-2)) - 9) % 14));
    n.passage = passage(n.topic, n.audience, n.date);
  }
  for (const [k, v] of Object.entries(s.cache))
    if (v.refs.some((r) => r.id === "N2")) delete s.cache[k];
  audit(
    s,
    conflict
      ? "Published conflicting notice N3"
      : "Published N2 version " + n.version,
  );
  for (const t of Object.values(s.cases))
    if (
      t.issue === "information" &&
      t.topic === "registration" &&
      t.cohort === "first-year"
    )
      answer(s, t, t.cohort);
  s.suggestions = null;
}
function tick(s) {
  for (const t of Object.values(s.cases)) {
    let x = t.transfer;
    if (!x || x.paused || x.stage !== "queued" || x.due > now()) continue;
    x.attempts++;
    if (s.switches.office || x.simulateFailure) {
      if (x.simulateFailure) {
        x.paused = true;
        delete x.simulateFailure;
      }
      x.due = now() + Math.min(15000, 1500 * x.attempts);
      history(
        s,
        t,
        "Delivery attempt " +
          x.attempts +
          " failed; " +
          t.owner +
          " retains ownership",
        "Worker",
      );
    } else {
      x.stage = "delivered";
      t.status = "Waiting for Registration to accept";
      t.next = "Registration to accept delivery";
      history(s, t, "Delivered " + x.id, "Worker");
      x.expected = t.version;
    }
  }
}
function transfer(s, t, simulateFailure = false) {
  if (t.owner !== "Finance" || t.transfer || t.issue === "review") return;
  t.transfer = {
    id: s.campus + "/" + t.id + "/" + t.version,
    stage: "queued",
    simulateFailure,
    attempts: 0,
    start: now(),
    due: now(),
  };
  t.status = "Transfer queued";
  t.next = "Deliver to Registration";
  history(s, t, "Finance verified payment and requested transfer");
  tick(s);
}
function accept(s, t, seen) {
  let x = t.transfer;
  if (
    !x ||
    x.stage !== "delivered" ||
    s.switches.office ||
    t.version !== seen ||
    x.expected !== seen
  )
    return;
  x.stage = "accepted";
  t.owner = "Registration";
  t.status = "Accepted by Registration";
  t.next = "investigate the block";
  history(s, t, "Accepted " + x.id);
}
export function attention(t) {
  let x = t.transfer;
  return (
    t.disputed ||
    (x &&
      ["queued", "delivered"].includes(x.stage) &&
      (x.attempts >= 2 || now() - x.start > 15000))
  );
}
function runBatch(s) {
  s.suggestions = [];
  for (const p of s.students.filter((p) => p.opt)) {
    for (const topic of p.topics) {
      let ns = eligible(s, { topic }, p.cohort);
      if (
        !ns.length ||
        !ns[0].date ||
        new Set(ns.map((n) => n.date)).size !== 1
      )
        continue;
      let days = (Date.parse(ns[0].date) - Date.parse(day)) / 86400000;
      if (days >= 0 && days <= 7)
        s.suggestions.push(
          p.name +
            " (" +
            p.cohort +
            ") · " +
            ns[0].title +
            " closes in " +
            days +
            " days · " +
            ns[0].id,
        );
    }
  }
  audit(s, "Ran reminder batch");
}

export function apply(s, cmd) {
  const { action: a, id, version } = cmd;
  const t = s.cases[id];
  if (
    [
      "simulate-transfer",
      "restore-transfer",
      "review",
      "first-year",
      "returning",
      "registrar",
      "transfer",
      "accept",
      "dispute",
      "correct",
    ].includes(a)
  ) {
    if (!t || !Object.hasOwn(s.cases, id) || t.version !== version)
      throw Error("Ticket changed. Refresh and try again.");
  }
  switch (a) {
    case "ai":
    case "office":
      s.switches[a] = !!cmd.value;
      audit(s, a + " switch " + (cmd.value ? "on" : "off"));
      if (a === "office" && !cmd.value) retry(s);
      break;
    case "student":
      if (!Number.isInteger(cmd.value) || !s.students[cmd.value])
        throw Error("Invalid student");
      s.student = cmd.value;
      break;
    case "opt":
      s.students[s.student].opt = !!cmd.value;
      s.suggestions = null;
      audit(s, "Updated reminder consent");
      break;
    case "tick":
      tick(s);
      break;
    case "restart":
      retry(s);
      audit(s, "Retried queued deliveries");
      break;
    case "first-year":
    case "returning":
      if (t.topic !== "registration" || t.issue !== "information")
        throw Error("Invalid cohort request");
      answer(s, t, a);
      break;
    case "registrar":
      if (t.next !== "Send to registrar") throw Error("Invalid referral");
      t.issue = "registration";
      t.owner = "Registration";
      t.status = "Awaiting registrar review";
      t.next = "Resolve conflicting or missing evidence";
      history(s, t, "Sent to registrar");
      break;
    case "review":
      if (t.status !== "Answered")
        throw Error("Only answered requests can be escalated.");
      t.issue = "review";
      t.owner = t.office || "General Helpdesk";
      t.status = "Awaiting staff review";
      t.next = "Staff will review the question and its supporting notice.";
      history(s, t, "Student requested review by " + t.owner);
      break;
    case "simulate-transfer":
      transfer(s, t, true);
      break;
    case "restore-transfer":
      if (!t.transfer?.paused) throw Error("This handoff is not paused.");
      delete t.transfer.paused;
      t.transfer.due = now();
      tick(s);
      break;
    case "transfer":
      transfer(s, t);
      break;
    case "accept":
      accept(s, t, version);
      break;
    case "dispute":
      t.disputed = true;
      history(s, t, "Assignment disputed");
      if (t.transfer?.stage === "delivered") t.transfer.expected = t.version;
      break;
    case "correct": {
      let reason = String(cmd.reason ?? "")
        .trim()
        .slice(0, 200);
      if (!Object.values(s.route).includes(cmd.owner))
        throw Error("Invalid office");
      if (!reason) throw Error("Enter a reason for the route correction.");
      if (t.transfer && t.transfer.stage !== "accepted")
        t.transfer.stage = "cancelled";
      t.transfer = null;
      t.disputed = false;
      t.owner = cmd.owner;
      t.status = "Assignment corrected";
      t.next = "Review case";
      history(s, t, "Corrected route to " + t.owner + " · " + reason);
      break;
    }
    case "revision":
      revise(s, false);
      break;
    case "conflict":
      revise(s, true);
      break;
    case "batch":
      runBatch(s);
      break;

    default:
      throw Error("Unknown operation");
  }
}
function retry(s) {
  for (const t of Object.values(s.cases))
    if (t.transfer?.stage === "queued") t.transfer.due = now();
  tick(s);
}
