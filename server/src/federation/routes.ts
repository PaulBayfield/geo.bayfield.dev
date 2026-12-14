// The dashboard's API for nodes (/api/app/nodes): everyone signed in can look, admins approve,
// suspend, revoke or forget them.

import { Hono, type Context } from "hono";
import { requireAdmin, type AppEnv } from "../auth.ts";
import { bad, body } from "../http.ts";
import { forgetNodeJobs } from "../import/jobs.ts";
import { deleteNode, listNodes, updateNode } from "./server.ts";

export const nodesApi = new Hono<AppEnv>();

const idOf = (c: Context) => c.req.param("id") ?? "";

nodesApi.get("/", async (c) => c.json(await listNodes()));

nodesApi.patch("/:id", requireAdmin, async (c) => {
  const b = await body(c);
  const status = b.status === undefined ? undefined : String(b.status);
  const kind = b.kind === undefined ? undefined : String(b.kind);
  if (status !== undefined && !["pending", "active", "suspended", "revoked"].includes(status)) throw bad("status is pending, active, suspended or revoked");
  if (kind !== undefined && !["own", "public"].includes(kind)) throw bad("kind is own or public");
  await updateNode(idOf(c), { status: status as never, kind: kind as never }, c.get("user").id);
  if (status === "revoked") await forgetNodeJobs(idOf(c));
  return c.json({ ok: true });
});

nodesApi.delete("/:id", requireAdmin, async (c) => {
  await forgetNodeJobs(idOf(c));
  await deleteNode(idOf(c));
  return c.json({ ok: true });
});
