import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { start } from "./server.js";
import { Agent, request } from "node:http";

if (process.send) {
  const server = start(process.argv[2]);
  await once(server, "listening");
  process.send(server.address().port);
} else {
  const count = 3000;
  const messages = [
    "My tuition was charged twice",
    "When is the registration deadline?",
    "I need a dorm room",
    "Help me please",
    "My fee was debited but registration still says blocked.",
  ];
  async function run(mode) {
    const dir = mkdtempSync(join(tmpdir(), "campusassist-"));
    const child = fork(new URL(import.meta.url), [join(dir, "test.sqlite")]);
    const agents = Array.from(
      { length: mode === "burst" ? count / 50 : 1 },
      () => new Agent({ keepAlive: true, maxSockets: 50, maxFreeSockets: 50 }),
    );
    try {
      const [port] = await once(child, "message");
      function send(body, path = "/api/VIT-A", agent = agents[0]) {
        return new Promise((resolve, reject) => {
          const req = request(
            {
              agent,
              host: "127.0.0.1",
              port,
              path,
              method: body ? "POST" : "GET",
              headers: { "Content-Type": "application/json" },
              signal: AbortSignal.timeout(30000),
            },
            (res) => {
              let raw = "";
              res.on("data", (chunk) => (raw += chunk));
              res.on("error", reject);
              res.on("end", () => {
                try {
                  if (res.statusCode !== 200) throw Error(raw);
                  resolve(JSON.parse(raw));
                } catch (e) {
                  reject(e);
                }
              });
            },
          );
          req.on("error", reject);
          req.end(body);
        });
      }
      // Establish idle sessions before the synchronized burst. No tickets created here.
      if (mode === "burst") {
        for (const agent of agents) {
          await Promise.all(
            Array.from({ length: 50 }, () =>
              send(null, "/benchmark.json", agent),
            ),
          );
        }
        const ready = agents.reduce(
          (sum, a) => sum + Object.values(a.freeSockets).flat().length,
          0,
        );
        if (ready !== count)
          throw Error("Expected 3000 warm connections, found " + ready);
      }
      const ids = new Map(),
        times = [];
      const startTime = performance.now();
      const jobs = Array.from({ length: count }, async (_, i) => {
        if (mode === "paced")
          await sleep(Math.max(0, startTime + i * 5 - performance.now()));
        const begin = mode === "burst" ? startTime : performance.now();
        const ticket = await send(
          JSON.stringify({
            action: "submit",
            text: messages[i % messages.length],
            key: "req-" + i,
          }),
          "/api/VIT-A",
          agents[i % agents.length],
        );
        times.push(performance.now() - begin);
        if (!ticket.owner || ticket.key !== "req-" + i)
          throw Error("Invalid receipt");
        ids.set(ticket.id, ticket.key);
      });
      const results = await Promise.allSettled(jobs);
      const elapsed = performance.now() - startTime;
      const snapshot = await send();
      const keys = new Set(
        Object.values(snapshot.cases)
          .filter((t) => t.owner && ids.get(t.id) === t.key)
          .map((t) => t.key),
      );
      times.sort((a, b) => a - b);
      const p = (q) => Math.ceil(times[Math.ceil(q * times.length) - 1]);
      const failures = results.filter((x) => x.status === "rejected");
      if (failures.length) console.error(failures[0].reason);
      return {
        mode,
        count,
        errors: failures.length,
        unique: ids.size,
        stored: snapshot.receipts.length,
        verified: keys.size,
        elapsedMs: Math.round(elapsed),
        rps: Math.round((times.length * 1000) / elapsed),
        p50: p(0.5),
        p95: p(0.95),
        p99: p(0.99),
        under2s: times.filter((x) => x < 2000).length,
      };
    } finally {
      for (const agent of agents) agent.destroy();
      child.kill();
      await once(child, "exit");
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const report = {
    node: process.version,
    platform: process.platform + " " + process.arch,
    runs: [],
  };
  for (const mode of ["paced", "burst"]) {
    const result = await run(mode);
    report.runs.push(result);
    console.log(result);
    if (
      result.errors ||
      result.stored !== count ||
      result.verified !== count ||
      result.unique !== count ||
      result.under2s < count * 0.95
    )
      process.exitCode = 1;
  }
  if (process.argv.includes("--save"))
    writeFileSync("benchmark.json", JSON.stringify(report, null, 2) + "\n");
}
