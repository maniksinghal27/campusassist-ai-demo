// Run the real workflow on a fresh in-memory campus. No AWS traffic or live writes.
import { seed, intake, apply } from "./domain.js";
import { day } from "./notices.js";

const paid = "My fee was debited but registration still says blocked.";
const deadline = "When is the registration deadline?";
function ask(s, text) {
  const t = intake(s, { text, key: "sim-" + (s.seq + 1) });
  s.selected = t.id;
  return t;
}
function act(s, action, value) {
  const t = s.cases[s.selected];
  apply(s, { action, value, id: t?.id, version: t?.version });
}
function firstYear(s) {
  ask(s, deadline);
  act(s, "first-year");
}
function activeDate(s) {
  return s.notices.find((n) => n.id === "N2").date;
}
const feeStep = [
  "Report a blocked payment",
  (s) => ask(s, paid),
  (s, t) => t.owner === "Finance",
];
const dateStep = [
  "Look up a first-year deadline",
  firstYear,
  (s, t) => t.evidence[0]?.id === "N2" && t.status === "Answered",
];
const restore = [
  "Reconnect Registration",
  (s) => act(s, "office", false),
  (s, t) => t.transfer.stage === "delivered" && t.owner === "Finance",
];
const accept = [
  "Accept the handoff",
  (s) => act(s, "accept"),
  (s, t) => t.owner === "Registration" && t.transfer.stage === "accepted",
];

export const scenarios = [
  {
    name: "Office outage",
    goal: "Finance must keep the ticket until Registration accepts it.",
    steps: [
      feeStep,
      [
        "Take Registration offline",
        (s) => {
          act(s, "office", true);
          act(s, "transfer");
        },
        (s, t) => t.owner === "Finance" && t.transfer.stage === "queued",
      ],
      [
        "Retry while offline",
        (s) => act(s, "restart"),
        (s, t) => t.transfer.attempts === 2 && t.owner === "Finance",
      ],
      restore,
      accept,
    ],
  },
  {
    name: "Classifier outage",
    goal: "Use a current notice for a factual question and send an action request to staff.",
    steps: [
      [
        "Disable the classifier",
        (s) => act(s, "ai", true),
        (s) => s.switches.ai,
      ],
      [
        "Ask for the registration deadline",
        firstYear,
        (s, t) => t.mode === "Verified fallback" && s.calls === 0,
      ],
      [
        "Report a payment problem",
        (s) => ask(s, paid),
        (s, t) => t.owner === "General Helpdesk" && s.calls === 0,
      ],
    ],
  },
  {
    name: "Conflicting dates",
    goal: "Show both notices and stop giving a single date until the Registrar resolves the conflict.",
    steps: [
      dateStep,
      [
        "Publish a contradictory notice",
        (s) => act(s, "conflict"),
        (s, t) =>
          t.status === "Conflicting notices" &&
          t.evidence.length === 2 &&
          !t.answer,
      ],
      [
        "Refer with both sources",
        (s) => act(s, "registrar"),
        (s, t) => t.owner === "Registration" && t.evidence.length === 2,
      ],
    ],
  },
  {
    name: "Deadline revision",
    goal: "Replace a cached date without changing the deadline for returning students.",
    steps: [
      dateStep,
      ["Repeat the same question", firstYear, (s) => s.hits === 1],
      [
        "Publish the new date",
        (s) => act(s, "revision"),
        (s, t) =>
          t.evidence[0].v === 2 &&
          Object.values(s.cache).every((c) => c.date === activeDate(s)),
      ],
      [
        "Check the other cohort",
        (s) => {
          ask(s, deadline);
          act(s, "returning");
        },
        (s, t) => t.evidence[0].id === "N1" && t.evidence[0].v === 1,
      ],
    ],
  },
  {
    name: "Missing evidence",
    goal: "A hostel application date cannot answer a cancellation question.",
    steps: [
      [
        "Find the application deadline",
        (s) => ask(s, "When do hostel applications close?"),
        (s, t) => t.status === "Answered",
      ],
      [
        "Ask for the cancellation deadline",
        (s) => ask(s, "What is the deadline to cancel my hostel room?"),
        (s, t) =>
          !t.answer &&
          t.owner === "Housing" &&
          t.status === "No current evidence",
      ],
      [
        "Try an expired opening notice",
        (s) => ask(s, "When do hostel applications open?"),
        (s, t) => !t.answer && t.next.includes("expired"),
      ],
    ],
  },
  {
    name: "Wrong assignment",
    goal: "Let a supervisor correct a disputed assignment and preserve the reason.",
    steps: [
      feeStep,
      [
        "Inject an incorrect route",
        (s) => correct(s, "Housing", "Simulated routing error"),
        (s, t) => t.owner === "Housing",
      ],
      [
        "Dispute the assignment",
        (s) => act(s, "dispute"),
        (s, t) => t.disputed,
      ],
      [
        "Return it to Finance",
        (s) => correct(s, "Finance", "Payment verification required"),
        (s, t) =>
          t.owner === "Finance" &&
          !t.disputed &&
          s.audit.at(-1)[3].includes("verification"),
      ],
    ],
  },
  {
    name: "Request surge",
    goal: "Process 300 synthetic requests in this browser. This checks logic only, without making network requests.",
    steps: [
      [
        "Process 300 requests",
        (s) => {
          for (let i = 0; i < 300; i++) {
            if (i % 3 === 0) firstYear(s);
            else ask(s, i % 3 === 1 ? paid : "Where is the library?");
          }
        },
        (s) =>
          s.receipts.length === 300 &&
          s.hits === 99 &&
          new Set(s.receipts).size === 300,
      ],
    ],
  },
  {
    name: "Document outage",
    goal: "Keep a verified deadline available during an outage. Escalate uncached questions until the source recovers.",
    steps: [
      dateStep,
      [
        "Disconnect the source and repeat the question",
        (s) => {
          s.switches.documents = true;
          firstYear(s);
        },
        (s, t) => s.hits === 1 && t.mode === "Verified snapshot",
      ],
      [
        "Request an uncached scholarship checklist",
        (s) => ask(s, "Which documents do I need for a scholarship?"),
        (s, t) =>
          !t.answer &&
          t.owner === "Scholarships" &&
          t.status === "No current evidence",
      ],
      [
        "Restore the source and repeat the lookup",
        (s) => {
          s.switches.documents = false;
          ask(s, "Which documents do I need for a scholarship?");
        },
        (s, t) => t.status === "Answered" && t.evidence[0].id === "S1",
      ],
    ],
  },
];
function correct(s, owner, reason) {
  const t = s.cases[s.selected];
  apply(s, { action: "correct", owner, reason, id: t.id, version: t.version });
}
export function checks(s) {
  const cases = Object.values(s.cases);
  const accepted = cases.flatMap((t) =>
    t.history.filter((h) => h[1].startsWith("Accepted ")).map((h) => h[1]),
  );
  return [
    ["Ownerless tickets", cases.filter((t) => !t.owner).length],
    ["Duplicate completed transfers", accepted.length - new Set(accepted).size],
    [
      "Cross-campus records",
      [...cases, ...s.notices, ...Object.values(s.cache)].filter(
        (t) => t.campus !== s.campus,
      ).length + s.audit.filter((a) => a[1] !== s.campus).length,
    ],
    [
      "Receipts missing a saved case",
      s.receipts.filter((id) => !s.cases[id]).length,
    ],
    [
      "Answers without current evidence",
      cases.filter(
        (t) =>
          t.status === "Answered" &&
          (!t.evidence?.length ||
            !t.evidence.every((r) =>
              s.notices.some(
                (n) =>
                  n.id === r.id &&
                  n.version === r.v &&
                  n.topic === t.topic &&
                  n.effective <= day &&
                  n.validUntil >= day &&
                  n.campus === s.campus &&
                  (n.audience === "all" || n.audience === t.cohort) &&
                  (!t.answer || n.passage === t.answer),
              ),
            )),
      ).length,
    ],
  ];
}

export function experiment(index, campus) {
  const s = seed(campus),
    scenario = scenarios[index],
    log = [];
  s.actor = "Simulator";
  function advance() {
    if (log.length >= scenario.steps.length || log.at(-1)?.failed) return;
    const [label, run, verify] = scenario.steps[log.length];
    try {
      run(s);
      const t = s.cases[s.selected];
      let detail = t
        ? [
            t.id,
            t.owner,
            t.status,
            t.mode === "Verified snapshot"
              ? "Verified snapshot · " + t.answer
              : t.answer || t.next,
          ].join(" · ")
        : s.audit.at(-1)[3];
      if (t?.transfer)
        detail +=
          " · " +
          t.transfer.attempts +
          (t.transfer.attempts === 1
            ? " delivery attempt"
            : " delivery attempts");
      if (t?.status === "Conflicting notices")
        detail +=
          " · " +
          t.evidence
            .map((r) => s.notices.find((n) => n.id === r.id).date)
            .join(" / ");
      if (s.receipts.length === 300)
        detail =
          s.receipts.length +
          " tickets · " +
          s.hits +
          " cache hits · " +
          s.calls +
          " classifications";
      log.push({
        label,
        detail,
        failed: !verify(s, t) || checks(s).some(([, count]) => count > 0),
      });
    } catch (error) {
      log.push({ label, failed: true, detail: error.message });
    }
  }
  return { s, scenario, log, advance };
}
