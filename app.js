import { pageFor, candidates, choose } from "./retrieval.js";
import { experiment, scenarios, checks } from "./simulator.js";
import { comparison } from "./evaluate.js";
import { supplement, day, resolveQuestion } from "./notices.js";
import { apply, attention, campuses, intake, seed } from "./domain.js";
const $ = (id) => document.getElementById(id);
const server = document.documentElement.dataset.storage === "sqlite";
const hosted =
  !server &&
  [
    "https://maniksinghal27.github.io",
    "https://campusassist.vian1.tech",
    "https://campusassist-vian.vercel.app",
  ].includes(location.origin);
const endpoint = "https://eun9ol5bgg.execute-api.ap-south-1.amazonaws.com";
let session;

async function cloud(campus, cmd) {
  if (!session) {
    // Keep the workspace credential out of URLs, logs and the ticket payload.
    session = await navigator.locks.request("campusassist-session", () => {
      const key = "campusassist.session.v1";
      let token = localStorage.getItem(key);
      if (!/^[a-f0-9]{64}$/.test(token)) {
        token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        localStorage.setItem(key, token);
      }
      return token;
    });
  }
  const response = await fetch(endpoint + "/api/" + campus, {
    method: cmd ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + session,
      "Content-Type": "application/json",
    },
    body: cmd ? JSON.stringify(cmd) : undefined,
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    cache: "no-store",
  });
  if (response.status === 429)
    throw Error("Demo busy. Wait a moment and retry.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Demo service unavailable.");
  return { s: result.state, receipt: result.receipt };
}
let state = { campus: campuses[0], role: "Student view" },
  current,
  limit = 18;
const site = () => current,
  isStaff = () => state.role === "Staff view";
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const now = () => Date.now(),
  button = (act, label) =>
    '<button data-act="' + act + '">' + label + "</button>";
function sourceButton(n) {
  return (
    '<button type="button" data-source="' +
    esc(n.id) +
    '" data-version="' +
    n.version +
    '">View ' +
    esc(n.id) +
    " · v" +
    n.version +
    " ↗</button>"
  );
}
let worker,
  indexPromise,
  searchRevision = 0;
function pdfIndex() {
  return (indexPromise ??= fetch("./assets/passages.json", {
    signal: AbortSignal.timeout(3500),
  })
    .then((r) => {
      if (!r.ok) throw Error("PDF index unavailable");
      return r.json();
    })
    .catch((e) => {
      indexPromise = null;
      throw e;
    }));
}
function pdfLink(n, page) {
  return (
    '<a target="_blank" rel="noopener" href="./assets/' +
    n.campus +
    ".pdf#page=" +
    page.page +
    '">Open ' +
    n.campus +
    " PDF · page " +
    page.page +
    " ↗</a>"
  );
}
function clearSearch() {
  searchRevision++;
  $("matches").replaceChildren();
}
$("question").addEventListener("input", clearSearch);
let warmed,
  modelReady = false;
function warmSearch() {
  if (warmed) return warmed;
  $("modelState").textContent = "Preparing PDF search… You can ask now.";
  warmed = new Promise((resolve, reject) => {
    worker = new Worker("./search-worker.js?v=guided");
    const fail = () => {
      clearTimeout(timer);
      reject(Error("Search unavailable"));
    };
    const timer = setTimeout(fail, 60000);
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (!data) return fail();
      if (data.progress) {
        $("modelState").textContent = "Loading PDF search · " + data.progress;
        return;
      }
      if (data.ready) {
        clearTimeout(timer);
        resolve(true);
      }
    };
    worker.postMessage({ warm: true });
  })
    .then(() => {
      modelReady = true;
      $("modelState").textContent = "";
      return true;
    })
    .catch(() => {
      worker?.terminate();
      worker = null;
      warmed = null;
      $("modelState").textContent = "Using approved notices and staff routing.";
      return false;
    });
  return warmed;
}
function rankPDFs(query, documents) {
  return new Promise((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer);
      worker?.terminate();
      worker = null;
      modelReady = false;
      warmed = null;
      reject(Error("Search unavailable"));
    };
    const timer = setTimeout(fail, 5000);
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (!Array.isArray(data)) return fail();
      clearTimeout(timer);
      resolve(data);
    };
    worker.postMessage({
      query: query.replace(/bursar(y|ies)/gi, "scholarship"),
      documents,
    });
  });
}
async function searchQuestion(automatic) {
  const query = $("question").value.trim(),
    result = $("matches");
  if (!query) {
    $("question").value = "";
    return $("question").reportValidity();
  }
  if (busy || $("pdfSearch").disabled) return;
  // Known topics use the authoritative versioned lookup on the server. Never
  // delay a report of a failed transaction while downloading the local model.
  const exact = resolveQuestion(query);
  if (
    automatic &&
    (exact ||
      current.switches.ai ||
      /block|debit|twice|refund|failed|charged|cannot|can't|unable|dispute|wrong|missing|not reflected|deduct|registration|enrol|urgent/i.test(
        query,
      ))
  )
    return submit(query);
  const revision = ++searchRevision;
  let found = false;
  const buttons = document.querySelectorAll("#intake .primary,#pdfSearch");
  buttons.forEach((b) => (b.disabled = true));
  result.textContent = "Checking current notices…";
  const fallback =
    ' <a href="#/notices">Browse approved notices</a> or ask CampusAssist for staff help.';
  try {
    if (current.switches.ai) throw Error("Offline");
    if (exact?.topic === "registration") {
      result.textContent =
        "Ask CampusAssist to choose a cohort and check its registration deadline.";
      return;
    }
    if (automatic && !modelReady) {
      if (
        navigator.connection?.saveData ||
        !(await Promise.race([
          warmSearch(),
          new Promise((r) => setTimeout(() => r(false), 1200)),
        ]))
      )
        return;
    } else if (!automatic && !(await warmSearch())) throw Error("Offline");
    if (revision !== searchRevision) return;
    const index = await pdfIndex();
    const docs = candidates(current, query, index);
    const ranked = docs.length ? await rankPDFs(query, docs) : [];
    if (revision !== searchRevision) return;
    const id = choose(ranked, candidates(current, query, index));
    const n = current.notices.find((n) => n.id === id);
    if (!n || (automatic && ranked[0].score < 0.53)) {
      if (!automatic)
        result.innerHTML = "No clear, current PDF match." + fallback;
      return;
    }
    found = true;
    result.innerHTML =
      "<b>Related passage · " +
      esc(n.title) +
      "</b><p>" +
      esc(n.passage) +
      "</p>" +
      pdfLink(n, pageFor(index, n)) +
      " · " +
      sourceButton(n);
    if (automatic) {
      const review = document.createElement("button");
      review.textContent = "Still need help? Send to staff";
      review.onclick = () => submit(query, n.id);
      result.append(" ", review);
    }
    result.scrollIntoView({ block: "nearest" });
    return;
  } catch {
    if (!automatic && revision === searchRevision)
      result.innerHTML = "Semantic search unavailable." + fallback;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
    if (automatic && revision === searchRevision && !found) {
      result.replaceChildren();
      submit(query);
    }
  }
}
$("pdfSearch").onclick = () => searchQuestion(false);

function showSource(id, version) {
  const n = current.notices.find(
    (row) => row.id === id && row.version === version,
  );
  if (!n) return;
  const dialog = $("sourceDoc");
  dialog.innerHTML =
    '<form method="dialog"><button>Close</button></form><p class="muted">' +
    esc(n.campus) +
    " · Sample circular " +
    esc(n.id) +
    " · v" +
    n.version +
    '</p><h2 id="sourceTitle">' +
    esc(n.title) +
    "</h2><b>" +
    esc(n.office) +
    "</b> · " +
    esc(n.audience) +
    "<p><mark>" +
    esc(n.passage) +
    "</mark></p><p>" +
    esc(n.detail) +
    "</p><small>Valid " +
    esc(n.effective) +
    " through " +
    esc(n.validUntil) +
    " · " +
    (n.validUntil < day ? "Expired" : "Demo date " + day) +
    "</small>";
  dialog.showModal();
  const link = document.createElement("p");
  dialog.append(link);
  pdfIndex()
    .then((index) => {
      const page = pageFor(index, n);
      if (page) link.innerHTML = pdfLink(n, page);
    })
    .catch(() => {
      link.textContent =
        "PDF unavailable. The approved passage is shown above.";
    });
}
function ticket(s, t) {
  if (!t)
    return '<p class="muted">Your saved receipt and next step will appear here.</p>';
  let x = t.transfer;
  let html =
    '<div class="box"><b>' +
    esc(t.id) +
    '</b> · <span class="badge">' +
    esc(t.owner) +
    "</span><br>" +
    esc(t.status) +
    "<br>Next step: " +
    esc(t.next) +
    "</div><p>" +
    esc(t.text) +
    "</p>";
  if (
    t.owner === "Finance" &&
    t.issue !== "review" &&
    !x &&
    /regist|enrol/i.test(t.text)
  ) {
    html +=
      '<div class="guideAction">' +
      (!isStaff()
        ? "<p>Finance needs to verify your payment. You can follow the staff side of this demo.</p>" +
          button("as-finance", "Continue as Finance →")
        : "<p>Verify the sample payment. Try an outage to see who keeps responsibility if delivery fails.</p>" +
          button("simulate-transfer", "Verify and simulate an outage")) +
      "</div>";
  }
  if (x?.paused)
    html +=
      '<div class="guideAction"><p>Registration is offline for this demo ticket. Finance still owns it.</p>' +
      button("restore-transfer", "Restore Registration and retry") +
      "</div>";
  else if (x && x.stage !== "accepted" && s.switches.office)
    html += button(
      "reconnect",
      "Reconnect the receiving office for this campus",
    );
  else if (x?.stage === "delivered" && !isStaff())
    html += button("as-finance", "Continue as Registration →");
  if (x?.stage === "accepted")
    html +=
      '<p class="good">Registration accepted the handoff. The original ticket and its history stay together.</p>' +
      (isStaff() ? button("as-student", "Return to student view") : "");
  if (isStaff() && t.prediction) {
    const p = t.prediction;
    html +=
      '<details><summary>How we chose the office</summary><p class="muted">TF-IDF classifier · ' +
      esc(p.rule) +
      (p.similarity > 0
        ? "<br>Closest topic: " +
          esc(p.candidate) +
          " · cosine similarity " +
          esc(p.similarity)
        : "") +
      "</p></details>";
  }
  if (
    t.status === "Which cohort applies?" ||
    (t.status === "Answered" && t.topic === "registration")
  )
    html +=
      '<div class="row">' +
      button("first-year", "First-year") +
      button("returning", "Returning") +
      "</div>";
  if (t.evidence?.length) {
    html +=
      "<h3>" +
      esc(
        t.status === "Answered" && s.switches.ai
          ? "Verified fallback"
          : t.mode || t.status,
      ) +
      "</h3>";
    for (const r of t.evidence) {
      let n = s.notices.find((n) => n.id === r.id && n.version === r.v);
      if (n)
        html +=
          "<blockquote><b>" +
          esc(n.title) +
          "</b><p>“" +
          esc(t.answer ?? n.passage) +
          "”</p><small>" +
          esc(n.office) +
          " · effective " +
          esc(n.effective) +
          "</small><br>" +
          sourceButton(n) +
          "</blockquote>";
    }
    if (t.next === "Send to registrar")
      html += button("registrar", "Send to registrar");
  }
  if (t.status === "Answered")
    html += button("review", "Still need help? Send to staff");
  if (x)
    html +=
      "<details><summary>Delivery attempts · " +
      x.attempts +
      "</summary><p>Transfer " +
      esc(x.id) +
      " · " +
      esc(x.stage) +
      " · attempts " +
      x.attempts +
      "</p></details>";
  if (isStaff()) {
    if (t.owner === "Finance" && !x && t.issue !== "review")
      html += button("transfer", "Verify payment and request transfer");
    if (x?.stage === "delivered")
      html +=
        '<button data-act="accept" data-version="' +
        t.version +
        '" ' +
        (s.switches.office ? "disabled" : "") +
        ">Accept delivery</button>";
    if (!t.disputed) html += button("dispute", "Dispute assignment");
  }
  return (
    html +
    (isStaff()
      ? "<details><summary>Case history · v" +
        t.version +
        '</summary><ol class="history">' +
        t.history
          .slice(-80)
          .map(
            (h) =>
              "<li><small>" +
              new Date(h[0]).toLocaleTimeString() +
              "</small> " +
              esc(h[1]) +
              "</li>",
          )
          .join("") +
        "</ol></details>"
      : "")
  );
}
function renderOverview(s) {
  const cases = Object.values(s.cases);
  const pending = cases.filter((t) =>
    ["delivered", "queued"].includes(t.transfer?.stage),
  );
  const answered = cases.filter((t) => t.status === "Answered");
  $("overviewContext").textContent = s.campus + " / " + state.role;
  $("stats").hidden = !cases.length;
  $("snapshot").innerHTML = [
    ["Saved tickets", cases.length],
    ["Pending transfers", pending.length],
    ["Answered requests", answered.length],
  ]
    .map(
      ([name, count]) =>
        "<div><small>" + name + "</small><strong>" + count + "</strong></div>",
    )
    .join("");
  const recent = s.receipts
    .slice(-6)
    .reverse()
    .map((id) => s.cases[id])
    .filter(Boolean);
  $("recentNote").textContent = recent.length
    ? "Latest submissions for " + s.campus
    : "";
  $("recentTickets").innerHTML =
    recent
      .map(
        (t) =>
          '<button class="ticket-row" data-act="inspect" data-id="' +
          esc(t.id) +
          '"><b>' +
          esc(t.id) +
          "</b><span>" +
          esc(t.text) +
          "<small>" +
          esc(t.status) +
          "</small></span><small>" +
          esc(t.owner) +
          "</small></button>",
      )
      .join("") ||
    '<p class="empty">No tickets yet. <a href="#/ask">Send a request</a> to track its progress here.</p>';
}
function connection(mode, label) {
  $("connection").dataset.state = mode;
  $("connection").textContent = label;
}
function markSynced() {
  connection(
    "ready",
    hosted
      ? "Cloud connected"
      : server
        ? "Server connected"
        : "Local workspace",
  );
  $("syncTime").textContent = "Last synced " + new Date().toLocaleTimeString();
}
function render() {
  let s = site(),
    t = s.cases[s.selected];
  renderOverview(s);
  if (lab.s.campus !== s.campus) {
    resetLab();
    tourFrame();
  }
  $("campus").value = s.campus;
  $("workspaceLink").textContent = isStaff() ? "Student workspace →" : "Staff workspace →";
  $("workspaceLink").href = isStaff() ? "#/overview" : "#/supervisor";
  for (let k of ["ai", "office"]) $(k).checked = s.switches[k];
  $("heading").textContent = isStaff() ? "Staff workspace" : "How can we help?";
  $("sourceWrap").hidden = !isStaff();
  $("count").textContent =
    s.receipts.length +
    (s.receipts.length === 1 ? " saved receipt · " : " saved receipts · ") +
    s.campus;
  let ids = s.receipts.slice(-30).reverse();
  if (t && !ids.includes(t.id)) ids.unshift(t.id);
  $("picker").innerHTML = ids.length
    ? ids.map((id) => "<option>" + esc(id) + "</option>").join("")
    : "<option>No tickets yet</option>";
  $("picker").value = s.selected;
  $("ticket").toggleAttribute("data-student", !isStaff());
  $("ticket").innerHTML = ticket(s, t);
  staffPages(s);
  $("auditTitle").textContent = s.campus + " · " + s.audit.length + " events";
  $("events").innerHTML =
    s.audit
      .slice(-limit)
      .reverse()
      .map(
        (a) =>
          '<div class="event">' +
          esc(a[3]) +
          "<small>" +
          new Date(a[0]).toLocaleTimeString() +
          " · " +
          esc(a[1]) +
          " · " +
          esc(a[2]) +
          " · " +
          esc(a[4] || "Workspace") +
          "</small></div>",
      )
      .join("") || "No activity yet.";
  const metrics = [
    ["Receipts issued", s.receipts.length],
    ["Cached-answer hits", s.hits],
    ["ML classifications", s.calls],
    [
      "Office work queue",
      Object.values(s.cases).filter((t) => t.issue !== "information").length,
    ],
    [
      "Transfers awaiting delivery",
      Object.values(s.cases).filter((t) => t.transfer?.stage === "queued")
        .length,
    ],
  ];
  $("metrics").innerHTML =
    '<div class="metrics">' +
    metrics
      .map(
        ([k, v]) =>
          "<div><strong>" + v + "</strong><small>" + k + "</small></div>",
      )
      .join("") +
    "</div>" +
    checks(s)
      .map(
        ([k, v]) =>
          '<div class="' +
          (v ? "bad" : "good") +
          '">' +
          (v ? "Review:" : "Passed:") +
          " " +
          k +
          ": " +
          v +
          "</div>",
      )
      .join("");
}
function staffOnly(title) {
  return (
    "<section><h2>" +
    title +
    '</h2><p class="muted">Open Staff workspace to review assignments.</p></section>'
  );
}
function staffPages(s) {
  let flags = Object.values(s.cases).filter(attention);
  $("console").innerHTML = !isStaff()
    ? staffOnly("Supervisor console")
    : "<section><h2>Supervisor console</h2><p>Review after two attempts, 15 seconds pending, or a disputed assignment.</p>" +
      flags
        .map(
          (t) =>
            '<button data-act="inspect" data-id="' +
            t.id +
            '">' +
            t.id +
            " · " +
            (t.disputed ? "Disputed" : "Pending transfer") +
            "</button>",
        )
        .join("") +
      (flags.length ? "" : '<p class="muted">No flagged assignments.</p>') +
      '<h3>Recent requests</h3>' +
      (s.receipts.length
        ? s.receipts.slice(-10).reverse().map((id) => {
            const request = s.cases[id];
            return '<button data-act="inspect" data-id="' + esc(id) + '">' +
              esc(id + " · " + request.owner + " · " + request.status) + '</button>';
          }).join(" ")
        : '<p class="muted">No requests yet.</p>') +
      (s.selected
        ? "<label>Correct ticket " +
          esc(s.selected) +
          ' <select id="newOwner">' +
          Object.values(s.route)
            .map((v) => "<option>" + v + "</option>")
            .join("") +
          '</select></label> <input id="reason" maxlength="200" placeholder="Reason for correction" aria-label="Reason for correction">' +
          button("correct", "Correct route")
        : "") +
      "</section>";
  $("notices").innerHTML =
    "<section><h2>Approved notices</h2><p>Sample university circulars · 7 January 2027</p>" +
    s.notices
      .map(
        (n) =>
          '<div class="source-row"><span>' +
          esc(n.title) +
          "<small>" +
          esc(n.office) +
          " · " +
          esc(n.audience) +
          (n.validUntil < day ? " · Expired" : "") +
          "</small></span>" +
          sourceButton(n) +
          "</div>",
      )
      .join("") +
    (isStaff()
      ? button("revision", "Publish revision") +
        button("conflict", "Add conflicting notice")
      : "") +
    "</section>";
  const consent = '<label><input type="checkbox" id="opt" ' +
    (s.students[s.student].opt ? "checked" : "") +
    "> Opt in to reminders</label>";
  $("reminders").innerHTML = !isStaff()
    ? '<section><h2>Reminders</h2><p>Choose whether to receive reminders for ' +
      esc(s.students[s.student].name) +
      '. This demo previews suggestions only. No messages are sent.</p>' +
      consent + '</section>'
    : '<section><h2>Reminder suggestions</h2><p>Suggestions only. Staff review reminders before any contact. Select the demo student for new requests and manage opt-in below.</p><select id="student">' +
      s.students
        .map(
          (p, i) =>
            '<option value="' +
            i +
            '" ' +
            (s.student === i ? "selected" : "") +
            ">" +
            p.name +
            " · " +
            p.cohort +
            "</option>",
        )
        .join("") +
      "</select> " + consent + "<div>" +
      button("batch", "Run recommender (batch)") +
      "</div>" +
      (s.suggestions === null
        ? ""
        : "<ul>" +
          s.suggestions.map((v) => "<li>" + esc(v) + "</li>").join("") +
          "</ul>" +
          (s.suggestions.length ? "" : "No eligible suggestions.")) +
      "</section>";
}

// Pages mode serializes read-modify-write across tabs in a single IndexedDB transaction.
function openLocal() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("campusassist.tickets", 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore("sites");
      const old = JSON.parse(
        localStorage.getItem("campusassist.offline.v1") || "null",
      );
      for (const c of campuses) {
        const s = old?.sites[c] ?? seed(c);
        s.route.housing = "Housing";
        store.put(s, c);
      }
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
let db;
function local(c, cmd) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("sites", cmd ? "readwrite" : "readonly");
    const store = tx.objectStore("sites");
    const req = store.get(c);
    let s, receipt;
    tx.oncomplete = () => resolve({ s, receipt });
    tx.onabort = () => reject(tx.error ?? Error("Storage unavailable"));
    req.onsuccess = () => {
      try {
        s = req.result;
        if (!cmd) return;
        s.actor = cmd.staff ? "Staff" : s.students[s.student].name;
        if (cmd.action === "submit") {
          receipt =
            Object.values(s.cases).find((t) => t.key === cmd.key) ??
            intake(s, cmd);
        } else if (cmd.action === "reset") {
          for (const campus of campuses) store.put(seed(campus), campus);
          s = seed(c);
        } else apply(s, cmd);
        store.put(s, c);
      } catch (error) {
        reject(error);
        tx.abort();
      }
    };
  });
}

async function api(c, cmd) {
  const res = await fetch(
    "./api/" + c,
    cmd
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Request failed");
  return data;
}

let busy = false,
  pending;
async function sync(cmd, select) {
  if (busy) return;
  busy = true;
  connection("pending", cmd ? "Saving changes" : "Refreshing tickets");
  lockPages(true);
  document.querySelector("#controls").inert = true;
  document.querySelector(".switches").inert = true;
  const campus = state.campus;
  try {
    if (cmd) cmd.staff = isStaff();
    let receipt, s;
    if (hosted) {
      ({ s, receipt } = await cloud(campus, cmd));
      $("storage").textContent =
        "Connected to AWS · Separate demo for this browser · Changes expire after 7 days of inactivity. Use sample data only.";
    } else if (server) {
      if (cmd) receipt = await api(campus, cmd);
      s = await api(campus);
    } else ({ s, receipt } = await local(campus, cmd));
    const previous = current?.campus === campus ? current.selected : null;
    const id = receipt?.id ?? select ?? previous;
    s.selected = Object.hasOwn(s.cases, id) ? id : (s.receipts.at(-1) ?? "");
    if (
      current?.campus !== s.campus ||
      current?.switches.ai !== s.switches.ai ||
      cmd ||
      JSON.stringify(current?.notices) !== JSON.stringify(s.notices)
    )
      clearSearch();
    current = supplement(s);
    markSynced();
    $("error").textContent =
      select && !s.cases[select] ? "Ticket not found in this campus." : "";
    if (receipt?.id) {
      pending = null;
      $("question").value = "";
      go("ticket");
    }
    render();
  } catch (error) {
    connection("error", "Sync interrupted");
    if (current) {
      state.campus = current.campus;
      render();
    }
    if (hosted && !current)
      $("storage").textContent =
        "Could not connect to AWS. Use Refresh tickets to retry.";
    $("error").textContent =
      error.message + " · Refresh to check saved tickets.";
  } finally {
    busy = false;
    lockPages(!current);
    $("controls").inert = !current;
    document.querySelector(".switches").inert = false;
    $("ai").disabled = $("office").disabled = !current;
  }
}

function submit(text, reviewNotice) {
  text = text.trim();
  if (!text || busy) return;
  const channel = isStaff() ? $("source").value : "web";
  if (
    pending?.text !== text ||
    pending.channel !== channel ||
    pending.reviewNotice !== reviewNotice ||
    pending.campus !== state.campus
  ) {
    pending = {
      action: "submit",
      key: crypto.randomUUID(),
      reviewNotice,
      text,
      channel,
      campus: state.campus,
    };
  }
  clearSearch();
  sync(pending);
}
$("intake").onsubmit = (e) => {
  e.preventDefault();
  searchQuestion(true);
};
$("campus").onchange = (e) => {
  clearSearch();
  state.campus = e.target.value;
  limit = 18;
  $("question").value = $("lookup").value = "";
  sync();
};
$("picker").onchange = (e) => sync(null, e.target.value);
$("refresh").onclick = () => sync();
$("reset").hidden = server;
$("reset").onclick = () => {
  if (
    !busy &&
    confirm(
      hosted
        ? "Clear your cloud demo tickets for " + state.campus + "?"
        : "Clear local demo tickets for both campuses?",
    )
  ) {
    $("lookup").value = $("question").value = "";
    sync({ action: "reset" });
  }
};
document.addEventListener("change", (e) => {
  const action = e.target.id;
  if (["ai", "office", "student", "opt"].includes(action))
    sync({
      action,
      value: action === "student" ? Number(e.target.value) : e.target.checked,
    });
});
document.addEventListener("click", (e) => {
  const source = e.target.closest("[data-source]");
  if (source)
    return showSource(source.dataset.source, Number(source.dataset.version));
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const action = b.dataset.act;
  if (action === "as-finance" || action === "as-student") {
    state.role = action === "as-student" ? "Student view" : "Staff view";
    render();
    return;
  }
  if (action === "reconnect") return sync({ action: "office", value: false });
  if (action === "cancel")
    return submit("When is the deadline to cancel my hostel room?");
  if (action === "scholarship")
    return submit("Which documents do I need for a scholarship?");
  if (action === "housing") return submit("Can I switch my dorm room?");
  if (action === "payment")
    return submit("My fee was debited but registration still says blocked.");
  if (action === "deadline")
    return submit("When is the registration deadline?");
  if (action === "more") {
    limit += 30;
    return render();
  }
  if (action === "lookup")
    return sync(null, $("lookup").value.trim().toUpperCase());
  if (action === "inspect") {
    go("ticket");
    return sync(null, b.dataset.id);
  }
  const t = current.cases[current.selected];
  sync({
    action,
    id: t?.id,
    version: t?.version,
    reason: $("reason")?.value,
    owner: $("newOwner")?.value,
  });
});
// Remove obsolete sample profile names without touching the ticket session.
try {
  for (const storage of [sessionStorage, localStorage])
    storage.removeItem("campusassist.user");
} catch {
  /* Browser storage can be disabled. */
}
const themeKey = "campusassist.theme";
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const label = "Switch to " + (theme === "dark" ? "light" : "dark") + " mode";
  $("theme").setAttribute("aria-label", label);
  $("theme").title = label;
}
try {
  setTheme(localStorage.getItem(themeKey) === "light" ? "light" : "dark");
} catch {
  /* Browser storage can be disabled. */
}
$("theme").onclick = () => {
  const theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  if (document.startViewTransition)
    document.startViewTransition(() => setTheme(theme));
  else setTheme(theme);
  try {
    localStorage.setItem(themeKey, theme);
  } catch {
    /* The choice still applies to this visit. */
  }
};
const pages = [...document.querySelectorAll("[data-page]")];
// The simulator stays usable while tickets are loading or saving.
function lockPages(locked) {
  for (const page of pages)
    page.inert =
      locked &&
      !["simulator", "demo", "plan", "architecture", "benchmark"].includes(
        page.dataset.page,
      );
}
const directPages = new Set(["supervisor", "demo", "simulator", "benchmark", "health", "audit", "plan", "architecture"]);
let hashTimer;
function highlight() {
  if ($("app").hidden) return;
  // The current page is the last one whose top has passed mid-screen.
  const active =
    pages.findLast((p) => !p.hidden && p.getBoundingClientRect().top <= innerHeight / 2) ??
    pages.find((p) => !p.hidden);
  // Animate a page in as soon as it enters the screen, not only once centred.
  for (const page of pages) {
    const box = page.getBoundingClientRect();
    page.classList.toggle(
      "seen",
      box.top < innerHeight * 0.85 && box.bottom > innerHeight * 0.15,
    );
  }
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === "#/" + active.dataset.page)
      link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  // Record the page once scrolling settles.
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    if (!$("app").hidden)
      history.replaceState(null, "", "#/" + active.dataset.page);
  }, 200);
}
function pan() {
  const scene = $("scene");
  const room = document.documentElement.scrollHeight - innerHeight;
  const progress = room > 0 ? Math.min(1, scrollY / room) : 0;
  const shift = progress * Math.max(0, scene.offsetHeight - innerHeight);
  scene.style.transform = `translate3d(-50%, ${-shift}px, 0)`;
}
function scrollToPage() {
  const active =
    pages.find((p) => location.hash === "#/" + p.dataset.page) ?? pages[0];
  active.scrollIntoView();
  pan();
  highlight();
}
// Update at most once per frame while scrolling.
let scrollQueued = false;
addEventListener(
  "scroll",
  () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      pan();
      highlight();
    });
  },
  { passive: true },
);
addEventListener("resize", pan);
// Following the same link twice fires no hashchange, so scroll directly.
function go(name) {
  if (location.hash === "#/" + name) scrollToPage();
  else location.hash = "#/" + name;
}
function route() {
  if (location.hash === "#/ask") history.replaceState(null, "", "#/overview");
  const open = pages.some((p) => location.hash === "#/" + p.dataset.page);
  $("login").hidden = open;
  $("app").hidden = !open;
  if (!open) return;
  const name = location.hash.slice(2);
  const previousRole = state.role;
  if (name === "supervisor") state.role = "Staff view";
  for (const page of pages) {
    page.hidden = directPages.has(name)
      ? page.dataset.page !== name
      : directPages.has(page.dataset.page);
  }
  if (current && previousRole !== state.role) render();
  if (!navigator.connection?.saveData && !current?.switches.ai) warmSearch();
  lockPages(!current || busy);
  scrollToPage();
  $("welcome").textContent = "Demo workspace";
  $("account").textContent = "Sample data only";
  $("avatar").textContent = "C";
}
$("guestEntry").onclick = () => go("overview");
$("home").onclick = () => {
  clearSearch();
  clearTimeout(hashTimer);
  state.role = "Student view";
  history.replaceState(null, "", location.pathname);
  route();
  scrollTo({ top: 0, behavior: "instant" });
  $("scene").style.transform = "";
};
$("search").onsubmit = (e) => {
  e.preventDefault();
  const id = $("query").value.trim().toUpperCase();
  if (!id || busy) return;
  go("ticket");
  sync(null, id);
};
addEventListener("hashchange", route);

document.querySelectorAll('#app a[href^="#/"]').forEach((link) => {
  link.onclick = (e) => {
    e.preventDefault();
    const destination = link.hash.slice(2);
    if (link.id === "workspaceLink" && isStaff()) {
      clearSearch();
      state.role = "Student view";
      if (current) render();
    }
    go(destination);
  };
});
let lab,
  selectedScenario = 0;
const scenarioIcons = {
  "Document outage": "M5 3h10l4 4v14H5zM14 3v6h5M9 13h6M9 17h4",
  "Office outage":
    "M3 21h18M5 21V4h14v17M9 8h1m4 0h1M9 12h1m4 0h1M10 21v-5h4v5",
  "Classifier outage":
    "M5 5h14v14H5zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m14 0h3M2 15h3m14 0h3M12 9v3m0 3h.01",
  "Conflicting dates": "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4m-6 6 4 5m0-5-4 5",
  "Deadline revision": "M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4 0v5l3 2",
  "Missing evidence": "M15 15l6 6M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M7 10h6",
  "Wrong assignment": "M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4",
  "Request surge": "M3 20V4m0 16h18M6 15l5-6 4 3 6-8m-6 0h6v6",
};
function resetLab(index = selectedScenario) {
  selectedScenario = index;
  lab = experiment(index, state.campus);
  const featured = [0, 2, 7];
  if (!featured.includes(index))
    $("moreScenarios").setAttribute("aria-expanded", "true");
  $("scenarios").innerHTML = scenarios
    .map(
      (item, i) =>
        '<button aria-pressed="' +
        (index === i) +
        (featured.includes(i) ? "" : '" class="extra') +
        '" data-index="' +
        i +
        '">' +
        `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${scenarioIcons[item.name] || ""}"/></svg>` +
        esc(item.name) +
        "</button>",
    )
    .join("");
  showChoices();
  drawLab();
}
function showChoices() {
  const expanded = $("moreScenarios").getAttribute("aria-expanded") === "true";
  for (const b of $("scenarios").querySelectorAll(".extra"))
    b.hidden = !expanded && b.getAttribute("aria-pressed") !== "true";
  $("moreScenarios").textContent = expanded
    ? "Show recommended scenarios"
    : "Explore more scenarios";
}
$("moreScenarios").onclick = () => {
  const b = $("moreScenarios");
  b.setAttribute(
    "aria-expanded",
    String(b.getAttribute("aria-expanded") !== "true"),
  );
  showChoices();
};
function drawLab() {
  const { scenario, log, s } = lab;
  const failed = log.some((entry) => entry.failed);
  const done = log.length === scenario.steps.length;
  $("labTitle").textContent = scenario.name;
  $("labGoal").textContent = scenario.goal;
  $("labContext").textContent =
    s.campus + " · " + log.length + " of " + scenario.steps.length + " steps";
  $("advance").hidden = failed || done;
  $("advance").textContent = scenario.steps[log.length]?.[0] ?? "Complete";
  $("finish").hidden = failed || done || scenario.steps.length - log.length < 2;
  $("steps").innerHTML = scenario.steps
    .map(([title], i) => {
      const row = log[i];
      return (
        '<li class="' +
        (row ? (row.failed ? "bad" : "done") : "muted") +
        '"><div><b>' +
        esc(title) +
        "</b>" +
        (row ? "<small>" + esc(row.detail) + "</small>" : "") +
        "</div></li>"
      );
    })
    .join("");
  $("outcome").className = failed ? "bad" : "good";
  $("outcome").textContent = failed
    ? "Check failed. Review the last step."
    : done
      ? "All steps passed · " +
        s.receipts.length +
        " saved · " +
        s.audit.length +
        " audit events"
      : "";
  $("safety").innerHTML = checks(s)
    .map(
      ([name, count]) =>
        "<div>" +
        esc(name) +
        '<b class="' +
        (count ? "bad" : "good") +
        '">' +
        (log.length ? count : "—") +
        "</b></div>",
    )
    .join("");
}
$("advance").onclick = () => {
  lab.advance();
  drawLab();
};
$("finish").onclick = () => {
  for (const step of lab.scenario.steps.slice(lab.log.length)) lab.advance();
  drawLab();
};
$("restartLab").onclick = () => resetLab();
$("scenarios").onclick = (e) => {
  const card = e.target.closest("[data-index]");
  if (card) resetLab(Number(card.dataset.index));
};
resetLab();
document.querySelectorAll("[data-run]").forEach((button) => {
  button.onclick = () => {
    resetLab(scenarios.findIndex((s) => s.name === button.dataset.run));
    $("finish").click();
    go("simulator");
  };
});
// Execute the same isolated workflows as the simulator, never the hosted API.
const tourStops = [
  [
    "A student pays but cannot register",
    "Office outage",
    1,
    "Finance verifies the payment first. The student has a receipt and a responsible office.",
  ],
  [
    "Registration is offline",
    "Office outage",
    3,
    "Watch the attempts increase. A retry must never leave the case without an owner.",
  ],
  [
    "The receiving office accepts",
    "Office outage",
    5,
    "Delivery alone cannot change ownership. Acceptance completes the handoff.",
  ],
  [
    "A deadline changes",
    "Deadline revision",
    3,
    "The new edition invalidates the old answer. Open a notice in the helpdesk to inspect its passage.",
  ],
  [
    "The document source fails",
    "Document outage",
    3,
    "A previously verified deadline stays available. An uncached checklist goes to staff.",
  ],
  [
    "The source recovers",
    "Document outage",
    4,
    "A fresh lookup can cite the checklist again. This is why we build routing first and add recommendations last.",
  ],
];
let elapsed = 0,
  clockId;
function tourFrame() {
  const i = Math.min(5, Math.floor(elapsed / 15));
  const [title, name, count, note] = tourStops[i];
  const run = experiment(
    scenarios.findIndex((s) => s.name === name),
    state.campus,
  );
  for (const step of run.scenario.steps.slice(0, count ?? undefined))
    run.advance();
  const event = run.log.at(-1);
  $("journey").replaceChildren(
    ...tourStops.map(([label], j) => {
      const b = document.createElement("button");
      b.textContent = String(j + 1);
      b.title = label;
      b.setAttribute("aria-label", label);
      if (i === j) b.setAttribute("aria-current", "step");
      b.onclick = () => moveTour(j - i);
      return b;
    }),
  );
  $("tourScene").innerHTML =
    "<h3>" +
    (i + 1) +
    " / 6 · " +
    esc(title) +
    "</h3><p>" +
    esc(note) +
    "</p><p class='tourTrace'>" +
    esc(event.failed ? "Check failed · " + event.detail : event.detail) +
    "</p>";
  const trace = $("tourScene").querySelector(".tourTrace");
  if (!event.failed) {
    const t = run.s.cases[run.s.selected];
    const change = [
      "Finance owns the payment check",
      "Finance still owns it after two failed attempts",
      "Registration accepted responsibility",
      run.log[0].detail.match(/\d+ January 2027/)?.[0] +
        " → " +
        t.answer?.match(/\d+ January 2027/)?.[0],
      "Verified copy available · New question sent to Scholarships",
      "Source restored · Checklist available",
    ];
    trace.innerHTML =
      "<strong>" + esc(change[i]) + "</strong><br>" + esc(event.detail);
  }
  if (i === 1 || i === 4) {
    const tryIt = document.createElement("button");
    tryIt.textContent = "Try this outage in the simulator";
    tryIt.onclick = () => {
      pauseTour();
      resetLab(scenarios.findIndex((s) => s.name === name));
      go("simulator");
    };
    $("tourScene").append(tryIt);
  }
  if (i === 5) {
    const source = document.createElement("a");
    source.href = "./assets/" + run.s.campus + ".pdf#page=7";
    source.target = "_blank";
    source.rel = "noopener";
    source.textContent = "Read the scholarship checklist · PDF p. 7";
    $("tourScene").append(source);
  }
  $("tourPrev").disabled = i === 0;
  $("tourNext").disabled = i === 5;
}
function tourTime() {
  $("tourBar").value = elapsed;
  $("tourTime").textContent = elapsed + " / 90 seconds";
  $("tourPlay").textContent = clockId
    ? "Pause"
    : elapsed === 90
      ? "Replay"
      : elapsed
        ? "Resume"
        : "Start tour";
}
function pauseTour() {
  clearInterval(clockId);
  clockId = null;
  tourTime();
}
$("tourPlay").onclick = () => {
  if (clockId) return pauseTour();
  if (elapsed === 90) elapsed = 0;
  tourFrame();
  clockId = setInterval(() => {
    elapsed++;
    if (elapsed === 90) return pauseTour();
    if (elapsed % 15 === 0) tourFrame();
    tourTime();
  }, 1000);
  tourTime();
};
function moveTour(delta) {
  elapsed = 15 * (Math.min(5, Math.floor(elapsed / 15)) + delta);
  pauseTour();
  tourFrame();
}
$("tourPrev").onclick = () => moveTour(-1);
$("tourNext").onclick = () => moveTour(1);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseTour();
});
new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) pauseTour();
}).observe($("tour"));
tourFrame();
tourTime();

const results = comparison();
$("routingReport").innerHTML =
  "<table><thead><tr><th>Set</th><th>Method</th><th>Correct</th><th>Wrong route</th><th>Deferred</th><th>Precision</th><th>Coverage</th></tr></thead><tbody>" +
  results
    .map(
      (r) =>
        "<tr><td>" +
        r.name +
        "</td><td>" +
        r.method +
        "</td><td>" +
        r.correct +
        "/" +
        r.total +
        "</td><td>" +
        r.wrongOffice +
        "</td><td>" +
        r.deferred +
        "</td><td>" +
        (r.precision === null ? "—" : (r.precision * 100).toFixed(1) + "%") +
        "</td><td>" +
        (r.coverage * 100).toFixed(1) +
        "%" +
        "</td></tr>",
    )
    .join("") +
  "</tbody></table><details><summary>Inspect missed cases</summary>" +
  results
    .map(
      (r) =>
        "<h3>" +
        r.name +
        " · " +
        r.method +
        "</h3><ul>" +
        r.errors
          .map(
            (e) =>
              "<li>" +
              esc(e.text) +
              " · expected " +
              e.expected +
              ", got " +
              e.issue +
              "</li>",
          )
          .join("") +
        "</ul>",
    )
    .join("") +
  "</details>";
route();
$("storage").textContent =
  (server ? "Shared SQLite database" : "IndexedDB · this browser only") +
  " · Demo data only. Do not enter personal information.";
try {
  if (hosted) $("storage").textContent = "Connecting to AWS…";
  else if (!server) db = await openLocal();
  await sync();
  // Background reads never lock the form. Ignore responses overtaken by an action or campus change.
  let polling = false;
  async function refreshInBackground() {
    if (
      polling ||
      busy ||
      location.hash === "#/simulator" ||
      $("app").hidden ||
      document.hidden ||
      !current
    )
      return;
    const before = current,
      campus = state.campus;
    polling = true;
    try {
      const fresh = hosted
        ? (await cloud(campus)).s
        : server
          ? await api(campus)
          : (await local(campus)).s;
      if (busy || current !== before || state.campus !== campus) return;
      markSynced();
      fresh.selected = Object.hasOwn(fresh.cases, before.selected)
        ? before.selected
        : (fresh.receipts.at(-1) ?? "");
      if (JSON.stringify(fresh) === JSON.stringify(before)) return;
      // A staff correction or a cohort selection may still be in progress.
      if (
        document.activeElement?.closest(
          "#console, #notices, #reminders, #ticket, #picker",
        )
      )
        return;
      if (
        fresh.switches.ai !== before.switches.ai ||
        JSON.stringify(fresh.notices) !== JSON.stringify(before.notices)
      )
        clearSearch();
      current = supplement(fresh);
      render();
    } catch {
      if (!busy && current === before && state.campus === campus)
        connection("error", "Sync interrupted");
    } finally {
      polling = false;
    }
  }
  setInterval(refreshInBackground, 15000);
  document.addEventListener("visibilitychange", refreshInBackground);
  window.addEventListener("online", refreshInBackground);
  setInterval(() => {
    if (
      current &&
      location.hash !== "#/simulator" &&
      !busy &&
      Object.values(current.cases).some(
        (t) =>
          t.transfer?.stage === "queued" &&
          !t.transfer.paused &&
          t.transfer.due <= now(),
      )
    )
      sync({ action: "tick" });
  }, 900);
} catch (error) {
  $("error").textContent = "Storage unavailable. " + error.message;
}

try {
  const report = await (await fetch("./benchmark.json")).json();
  $("report").innerHTML = report.runs
    .map(
      (r) =>
        "<h3>" +
        (r.mode === "burst"
          ? "3,000 concurrent submissions · warm connections"
          : "200 requests/s for 15 seconds") +
        '</h3><div class="metrics">' +
        [
          [r.p95 + " ms", "P95 receipt"],
          [r.verified + "/" + r.count, "Verified tickets"],
          [r.errors, "HTTP or request errors"],
          [((100 * r.under2s) / r.count).toFixed(1) + "%", "Under 2 seconds"],
        ]
          .map(
            ([value, label]) =>
              "<div><strong>" +
              esc(value) +
              "</strong><small>" +
              label +
              "</small></div>",
          )
          .join("") +
        "</div>",
    )
    .join("");
} catch {
  $("report").textContent = "Benchmark results unavailable.";
}
