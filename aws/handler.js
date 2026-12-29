import { supplement } from "../notices.js";
import {
  DynamoDBClient,
  GetItemCommand,
  PutItemCommand,
} from "@aws-sdk/client-dynamodb";
import { apply, campuses, intake, seed } from "../domain.js";

const db = new DynamoDBClient({ maxAttempts: 2 });
const TableName = process.env.TABLE;
const reply = (statusCode, data) => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(data),
});
const fail = (code, error) => reply(code, { error });

export async function handler(event) {
  const { headers, rawPath, body = "", requestContext } = event;
  const campus = rawPath.split("/")[2];
  const token = headers.authorization ?? "";
  if (
    !process.env.ORIGIN.split(",").includes(headers.origin) ||
    !/^Bearer [0-9a-f]{64}$/.test(token)
  )
    return fail(403, "Demo session required");
  if (!campuses.includes(campus) || rawPath !== "/api/" + campus)
    return fail(404, "Unknown campus");
  const write = requestContext.http.method === "POST";
  if (
    write &&
    (headers["content-type"] !== "application/json" ||
      event.isBase64Encoded ||
      body.length > 10000)
  )
    return fail(400, "Expected a small JSON request");
  let cmd;
  if (write) {
    try {
      cmd = JSON.parse(body);
    } catch {
      return fail(400, "Invalid JSON");
    }
    if (!cmd?.action) return fail(400, "Missing action");
  }
  const Key = { workspace: { S: token.slice(7) + "/" + campus } };
  // Compare-and-swap the entire bounded judge workspace, including its audit log.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const { Item } = await db.send(
        new GetItemCommand({ TableName, Key, ConsistentRead: true }),
      );
      const now = Math.floor(Date.now() / 1000);
      const s =
        Item && +Item.expires.N > now && cmd?.action !== "reset"
          ? JSON.parse(Item.snapshot.S)
          : seed(campus);
      supplement(s);
      if (!write) return reply(200, { state: s });
      s.actor = cmd.staff ? "Staff" : s.students[s.student].name;
      let receipt;
      try {
        if (cmd.action === "submit") {
          const old = Object.values(s.cases).find((t) => t.key === cmd.key);
          if (old) {
            if (
              old.text !== cmd.text?.trim() ||
              old.channel !== (cmd.channel ?? "web")
            )
              return fail(409, "Request key already used");
            return reply(200, { state: s, receipt: old });
          }
          receipt = intake(s, cmd);
        } else if (cmd.action !== "reset") apply(s, cmd);
      } catch (e) {
        return fail(
          400,
          e instanceof TypeError ? "Invalid request" : e.message,
        );
      }
      const snapshot = JSON.stringify(s);
      if (Buffer.byteLength(snapshot) > 96000)
        return fail(409, "Demo workspace full. Reset this campus to continue.");
      await db.send(
        new PutItemCommand({
          TableName,
          Item: {
            ...Key,
            snapshot: { S: snapshot },
            revision: { S: crypto.randomUUID() },
            expires: { N: String(now + 7 * 86400) },
          },
          ...(Item
            ? {
                ConditionExpression: "revision = :previous",
                ExpressionAttributeValues: { ":previous": Item.revision },
              }
            : { ConditionExpression: "attribute_not_exists(workspace)" }),
        }),
      );
      return reply(200, { state: s, receipt });
    } catch (error) {
      if (error.name !== "ConditionalCheckFailedException")
        return fail(503, "Storage unavailable. Try again.");
    }
  }
  return fail(409, "Concurrent update. Refresh and try again.");
}
