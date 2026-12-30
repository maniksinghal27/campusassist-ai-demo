import { supplement } from "./notices.js";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { apply, campuses, intake, seed } from "./domain.js";

function store(file) {
  const db = new DatabaseSync(file);
  db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA synchronous=FULL;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS sites(campus TEXT PRIMARY KEY, meta TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tickets(campus TEXT, id TEXT, request TEXT NOT NULL, body TEXT NOT NULL,
 PRIMARY KEY(campus,id), UNIQUE(campus,request));
 CREATE TABLE IF NOT EXISTS events(campus TEXT, body TEXT NOT NULL);
 `);
  const meta = db.prepare("SELECT meta FROM sites WHERE campus=?");
  const put = db.prepare("INSERT OR REPLACE INTO sites VALUES (?,?)");
  const byKey = db.prepare(
    "SELECT body FROM tickets WHERE campus=? AND request=?",
  );
  const insert = db.prepare("INSERT INTO tickets VALUES (?,?,?,?)");
  const update = db.prepare(
    "UPDATE tickets SET body=? WHERE campus=? AND id=?",
  );
  const log = db.prepare("INSERT INTO events VALUES (?,?)");
  const rows = db.prepare(
    "SELECT body FROM tickets WHERE campus=? ORDER BY rowid",
  );
  const events = db.prepare(
    "SELECT body FROM events WHERE campus=? ORDER BY rowid",
  );
  function read(c, full) {
    const data = meta.get(c);
    const s = data
      ? { ...JSON.parse(data.meta), cases: {}, receipts: [], audit: [] }
      : seed(c);
    supplement(s);
    if (full) {
      for (const { body } of rows.all(c)) {
        const t = JSON.parse(body);
        s.cases[t.id] = t;
        s.receipts.push(t.id);
      }
      s.audit = events.all(c).map((row) => JSON.parse(row.body));
    }
    return s;
  }
  function execute(c, cmd) {
    // Intake only reads campus metadata and the retry key, regardless of queue depth.
    const create = cmd?.action === "submit";
    const s = read(c, !create);
    if (!cmd) return s;
    s.actor = cmd.staff ? "Staff" : s.students[s.student].name;
    const before = s.audit.length;
    let result;
    if (create) {
      const old = typeof cmd.key === "string" && byKey.get(c, cmd.key);
      if (old) {
        const ticket = JSON.parse(old.body);
        if (
          ticket.text !== cmd.text?.trim() ||
          ticket.channel !== (cmd.channel ?? "web")
        )
          throw Error("Request key already used");
        return ticket;
      }
      result = intake(s, cmd);
      insert.run(c, result.id, result.key, JSON.stringify(result));
    } else {
      const versions = new Map(
        Object.values(s.cases).map((t) => [t.id, t.version]),
      );
      apply(s, cmd);
      for (const t of Object.values(s.cases)) {
        if (t.version !== versions.get(t.id))
          update.run(JSON.stringify(t), c, t.id);
      }
      result = { ok: true };
    }
    for (const event of s.audit.slice(before))
      log.run(c, JSON.stringify(event));
    const { cases, receipts, audit, actor, ...rest } = s;
    put.run(c, JSON.stringify(rest));
    return result;
  }
  return {
    run(c, cmd) {
      db.exec(cmd ? "BEGIN IMMEDIATE" : "BEGIN");
      try {
        const result = execute(c, cmd);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close(),
  };
}

export function start(file, port = 0) {
  const storage = store(file);
  const assets = new Map(
    [
      "index.html",
      "app.js",
      "search-worker.js",
      "retrieval.js",
      "assets/passages.json",
      "domain.js",
      "classifier.js",
      "notices.js",
      "simulator.js",
      "evaluate.js",
      "benchmark.json",
    ].map((name) => [
      "/" + name,
      readFileSync(new URL(name, import.meta.url), "utf8"),
    ]),
  );
  for (const theme of ["dark", "light"]) {
    const name = `assets/${theme}-scene.webp`;
    assets.set("/" + name, readFileSync(new URL(name, import.meta.url)));
  }
  for (const name of [
    "VIT-A.pdf",
    "VIT-B.pdf",
    "search/ort.wasm.min.js",
    "search/ort-wasm-simd.wasm",
    "search/vocab.txt",
    "search/minilm.onnx",
    "search/ORT-LICENSE",
    "search/MiniLM-LICENSE",
  ]) {
    assets.set(
      "/assets/" + name,
      readFileSync(new URL("assets/" + name, import.meta.url)),
    );
  }
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
      const pathname = req.url.split("?")[0];
      const path = pathname === "/" ? "/index.html" : pathname;
      if (req.method === "GET" && assets.has(path)) {
        if (path === "/index.html")
          res.setHeader("Content-Type", "text/html; charset=utf-8");
        else if (path.endsWith(".js"))
          res.setHeader("Content-Type", "text/javascript");
        else if (path.endsWith(".webp"))
          res.setHeader("Content-Type", "image/webp");
        else if (path.endsWith(".pdf"))
          res.setHeader("Content-Type", "application/pdf");
        else if (path.endsWith(".wasm"))
          res.setHeader("Content-Type", "application/wasm");
        else if (path.endsWith(".onnx"))
          res.setHeader("Content-Type", "application/octet-stream");
        else if (path.startsWith("/assets/search/"))
          res.setHeader("Content-Type", "text/plain");
        const content = assets.get(path);
        return res.end(
          path === "/index.html"
            ? content.replace('data-storage="browser"', 'data-storage="sqlite"')
            : content,
        );
      }
      const campus = path.split("/")[2];
      if (
        !campuses.includes(campus) ||
        path !== "/api/" + campus ||
        !["POST", "GET"].includes(req.method)
      ) {
        res.writeHead(404).end("{}");
        return;
      }
      let cmd;
      if (req.method === "POST") {
        if (req.headers["content-type"] !== "application/json")
          throw Error("JSON required");
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 10000) throw Error("Request too large");
        }
        cmd = JSON.parse(body);
        if (!cmd?.action) throw Error("Missing action");
      }
      res.end(JSON.stringify(storage.run(campus, cmd)));
    } catch (error) {
      const failed = error.code?.startsWith("ERR_SQLITE");
      res.writeHead(failed ? 503 : 400).end(
        JSON.stringify({
          error: failed ? "Storage unavailable" : error.message,
        }),
      );
    }
  });
  server.on("close", storage.close);
  return server.listen(port, "127.0.0.1", () => {
    if (import.meta.main)
      console.log(
        "CampusAssist demo http://127.0.0.1:" + server.address().port,
      );
  });
}
if (import.meta.main) {
  mkdirSync("data", { recursive: true });
  start("data/tickets.sqlite", Number(process.env.PORT ?? 8080));
}
