// The dashboard's API for nodes (/api/app/nodes): everyone signed in can look, admins approve,
// suspend, revoke or forget them, pick which of their regions are served, and make invite codes.

import { Hono, type Context } from "hono";
import { requireAdmin, type AppEnv } from "../auth.ts";
import { bad, body } from "../http.ts";
import { forgetNodeJobs } from "../import/jobs.ts";
import { createInvite, deleteInvite, listInvites } from "./invites.ts";
import { deleteNode, listNodes, updateNode } from "./server.ts";

export const nodesApi = new Hono<AppEnv>();

const idOf = (c: Context) => c.req.param("id") ?? "";

nodesApi.get("/", async (c) => c.json(await listNodes()));

// Before /:id. Only admins see invites (an unused one lets a server in).
nodesApi.get("/invites", requireAdmin, async (c) => c.json(await listInvites()));

nodesApi.post("/invites", requireAdmin, async (c) => {
  const b = await body(c);
  const kind = b.kind === "own" ? "own" : b.kind === "public" ? "public" : null;
  if (!kind) throw bad("kind is own or public");
  const days = Number(b.days ?? 7);
  if (!Number.isInteger(days) || days < 1 || days > 90) throw bad("An invite lasts 1 to 90 days");
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 200) : "";
  const { fingerprint } = await listNodes();
  return c.json(await createInvite({ kind, note, days, fingerprint }, c.get("user").id), 201);
});

nodesApi.delete("/invites/:id", requireAdmin, async (c) => {
  await deleteInvite(idOf(c));
  return c.json({ ok: true });
});

nodesApi.patch("/:id", requireAdmin, async (c) => {
  const b = await body(c);
  const status = b.status === undefined ? undefined : String(b.status);
  const kind = b.kind === undefined ? undefined : String(b.kind);
  if (status !== undefined && !["pending", "active", "suspended", "revoked"].includes(status)) throw bad("status is pending, active, suspended or revoked");
  if (kind !== undefined && !["own", "public"].includes(kind)) throw bad("kind is own or public");
  let disabledRegions: string[] | undefined;
  if (b.disabledRegions !== undefined) {
    if (!Array.isArray(b.disabledRegions) || b.disabledRegions.length > 1000 || !b.disabledRegions.every((r) => typeof r === "string" && r.length <= 100))
      throw bad("disabledRegions is a list of region ids");
    disabledRegions = [...new Set(b.disabledRegions as string[])];
  }
  await updateNode(idOf(c), { status: status as never, kind: kind as never, disabledRegions }, c.get("user").id);
  if (status === "revoked") await forgetNodeJobs(idOf(c));
  return c.json({ ok: true });
});

nodesApi.delete("/:id", requireAdmin, async (c) => {
  await forgetNodeJobs(idOf(c));
  await deleteNode(idOf(c));
  return c.json({ ok: true });
});
