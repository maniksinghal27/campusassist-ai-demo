// Opt-in live check against a fresh, isolated workspace. Never load test this endpoint.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const url = "https://eun9ol5bgg.execute-api.ap-south-1.amazonaws.com/api/";
const session = () => "Bearer " + randomBytes(32).toString("hex");
const token = session();
const origin = process.env.DEMO_ORIGIN ?? "https://maniksinghal27.github.io";
async function call(cmd, auth = token, status = 200, campus = "VIT-A") {
  await wait(250);
  const res = await fetch(url + campus, {
    method: cmd ? "POST" : "GET",
    headers: {
      origin,
      authorization: auth,
      "content-type": "application/json",
    },
    body: JSON.stringify(cmd),
  });
  const result = await res.json();
  assert.equal(res.status, status, result.error || result.message);
  assert.equal(res.headers.get("access-control-allow-origin"), origin);
  return result;
}
const denied = await fetch(url + "VIT-A", {
  headers: { origin: origin + ".example.org", authorization: token },
});
assert.equal(denied.status, 403);
assert.equal(denied.headers.has("access-control-allow-origin"), false);
await call(undefined, "", 403);
const cmd = {
  action: "submit",
  key: crypto.randomUUID(),
  text: "I need a different dorm room",
};
const [a, b] = await Promise.all([
  call(cmd),
  call({ ...cmd, key: crypto.randomUUID() }),
]);
assert.notEqual(a.receipt.id, b.receipt.id);
assert.equal(a.receipt.owner, "Housing");
assert.equal((await call(cmd)).receipt.id, a.receipt.id);
assert.equal((await call()).state.receipts.length, 2);
assert.equal((await call(undefined, session())).state.receipts.length, 0);
assert.equal(
  (await call(undefined, token, 200, "VIT-B")).state.receipts.length,
  0,
);
assert.equal((await call({ action: "reset" })).state.receipts.length, 0);
console.log(
  "Passed session and campus separation, concurrent intake, replay, readback and reset",
);
