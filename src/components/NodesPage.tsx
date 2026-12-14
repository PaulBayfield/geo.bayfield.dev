// Nodes: other servers holding some of the regions (docs/distributed.md). This core's address and
// fingerprint, who may join (registration) and the invite codes, how a region held twice is shared
// out, then the nodes: pending ones first, to approve or refuse; the others to suspend, revoke or
// forget, with the regions each serves.

import { useState } from "react";
import { api, TRUST_PARTS, type NodeInfo, type NodeInvite, type NodesList, type ServiceSettings } from "../lib/api";
import { useApp } from "../lib/app";
import { invalidate, useApi } from "../lib/hooks";
import { useSettings } from "../lib/settings";
import { ConfirmDialog, CopyButton, Dialog, Flags, useToast } from "./common";
import { Plus, Share, Trash } from "./icons";
import { Switch } from "./settings/common";

type Settings = ServiceSettings["nodes"];

export function NodesPage() {
  const { t, f } = useSettings();
  const { admin } = useApp();
  const toast = useToast();
  const list = useApi<NodesList>("/app/nodes", true);
  const invites = useApi<NodeInvite[]>(admin ? "/app/nodes/invites" : null);
  const settingsReq = useApi<ServiceSettings>("/app/settings");
  const nodeSettings = settingsReq.data?.nodes;
  const [inviting, setInviting] = useState(false);
  const [created, setCreated] = useState<NodeInvite | null>(null);
  const [confirm, setConfirm] = useState<{ node: NodeInfo; action: "revoke" | "forget" } | null>(null);

  const reload = () => {
    invalidate("/app/nodes");
    list.reload();
  };
  const reloadInvites = () => {
    invalidate("/app/nodes/invites");
    invites.reload();
  };

  const change = async (node: NodeInfo, body: Partial<Pick<NodeInfo, "status" | "kind" | "disabledRegions">>) => {
    try {
      await api(`/app/nodes/${node.id}`, { method: "PATCH", body });
      invalidate("/app/regions");
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const saveSettings = async (patch: Partial<Settings>) => {
    try {
      await api("/app/settings/nodes", { method: "PATCH", body: { ...nodeSettings, ...patch } });
      invalidate("/app/settings");
      settingsReq.reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const data = list.data;
  if (data && !data.enabled) {
    return (
      <div className="page">
        <div className="empty-state">
          <Share size={28} />
          <h2>{t("nodesOff")}</h2>
          <p className="muted">{t("nodesOffHint")}</p>
          <pre className="code-sample">FEDERATION_PORT=8841</pre>
        </div>
      </div>
    );
  }

  const pending = (data?.nodes ?? []).filter((n) => n.status === "pending");
  const others = (data?.nodes ?? []).filter((n) => n.status !== "pending");
  const openInvites = (invites.data ?? []).filter((i) => !i.usedAt && new Date(i.expiresAt) > new Date());

  return (
    <div className="page nodes-page">
      <section>
        <h2 className="section-title">{t("thisCore")}</h2>
        <dl className="facts">
          <dt>{t("nodeAddress")}</dt>
          <dd className="mono">{data?.address ?? "—"}</dd>
          <dt>{t("fingerprint")}</dt>
          <dd className="mono nodes-fingerprint">
            {data?.fingerprint ?? "—"}
            {data?.fingerprint && <CopyButton text={data.fingerprint} />}
          </dd>
          <dt>{t("protocol")}</dt>
          <dd>{data?.protocol}</dd>
        </dl>
      </section>

      {nodeSettings && (
        <section className="settings-rows">
          <h2 className="section-title">{t("nodeSettings")}</h2>
          <label className="field">
            {t("registration")}
            <select className="text-field" value={nodeSettings.registration} disabled={!admin} onChange={(e) => void saveSettings({ registration: e.target.value as Settings["registration"] })}>
              <option value="invite">{t("registrationInvite")}</option>
              <option value="open">{t("registrationOpen")}</option>
              <option value="closed">{t("registrationClosed")}</option>
            </select>
            <span className="small muted">{t("registrationHint")}</span>
          </label>
          <label className="field">
            {t("maxAgeDays")}
            <input
              className="text-field"
              type="number"
              min={0}
              max={365}
              defaultValue={nodeSettings.maxAgeDays}
              key={nodeSettings.maxAgeDays}
              disabled={!admin}
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (Number.isInteger(n) && n >= 0 && n <= 365 && n !== nodeSettings.maxAgeDays) void saveSettings({ maxAgeDays: n });
              }}
            />
            <span className="small muted">{t("maxAgeDaysHint")}</span>
          </label>
          <div className="field">
            <span className="with-switch">
              <Switch checked={nodeSettings.spread} disabled={!admin} label={t("spreadLoad")} onChange={(spread) => void saveSettings({ spread })} />
              {t("spreadLoad")}
            </span>
            <span className="small muted">{t("spreadLoadHint")}</span>
          </div>
        </section>
      )}

      {admin && (
        <section>
          <div className="section-head">
            <h2 className="section-title">{t("invites")}</h2>
            <button className="text-button small" onClick={() => setInviting(true)}>
              <Plus size={14} />
              {t("newInvite")}
            </button>
          </div>
          <p className="small muted">{t("invitesHint")}</p>
          {openInvites.length > 0 && (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("note")}</th>
                    <th>{t("nodeKind")}</th>
                    <th>{t("expires")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {openInvites.map((i) => (
                    <tr key={i.id}>
                      <td>{i.note || <span className="muted">{i.id}</span>}</td>
                      <td>{t(i.kind === "own" ? "kindOwn" : "kindPublic")}</td>
                      <td className="small">{f.relative(i.expiresAt, t)}</td>
                      <td className="row-actions">
                        <button
                          className="icon-button small danger"
                          title={t("delete")}
                          onClick={async () => {
                            await api(`/app/nodes/invites/${i.id}`, { method: "DELETE" });
                            reloadInvites();
                          }}
                        >
                          <Trash size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {pending.length > 0 && (
        <section>
          <h2 className="section-title">{t("pendingNodes")}</h2>
          <p className="small muted">{t("pendingNodesHint")}</p>
          {pending.map((n) => (
            <NodeCard key={n.id} node={n} onChange={change} onConfirm={(action) => setConfirm({ node: n, action })} />
          ))}
        </section>
      )}

      <section>
        <h2 className="section-title">{t("nodes")}</h2>
        {data && others.length === 0 && <p className="muted">{t("noNodes")}</p>}
        {others.map((n) => (
          <NodeCard key={n.id} node={n} onChange={change} onConfirm={(action) => setConfirm({ node: n, action })} />
        ))}
      </section>

      {inviting && (
        <InviteDialog
          onClose={() => setInviting(false)}
          onCreated={(i) => {
            setInviting(false);
            setCreated(i);
            reloadInvites();
          }}
        />
      )}
      {created && (
        <Dialog title={t("inviteCreated")} onClose={() => setCreated(null)} wide>
          <p className="dialog-text">{t(created.kind === "own" ? "inviteCreatedOwn" : "inviteCreatedPublic")}</p>
          <div className="link-row">
            <input className="text-field mono" readOnly value={created.code} onFocus={(e) => e.target.select()} autoFocus />
            <CopyButton text={created.code!} className="primary-button" label={t("copy")} />
          </div>
          <pre className="code-sample">{`GEOPOL_ROLE=node
DATABASE_URL=postgres://…
NODE_NAME=…
NODE_CONTACT=…
NODE_INVITE=${created.code}`}</pre>
          <div className="dialog-actions">
            <button className="primary-button" onClick={() => setCreated(null)}>
              {t("done")}
            </button>
          </div>
        </Dialog>
      )}
      {confirm && (
        <ConfirmDialog
          title={t(confirm.action === "revoke" ? "revokeNode" : "forgetNode")}
          text={t(confirm.action === "revoke" ? "revokeNodeHint" : "forgetNodeHint", { name: confirm.node.name })}
          action={t(confirm.action === "revoke" ? "revoke" : "forget")}
          onConfirm={async () => {
            if (confirm.action === "revoke") await change(confirm.node, { status: "revoked" });
            else {
              await api(`/app/nodes/${confirm.node.id}`, { method: "DELETE" });
              invalidate("/app/regions");
              reload();
            }
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

/** One node: who it is, what it holds, and what an admin can do with it. */
function NodeCard({
  node: n,
  onChange,
  onConfirm,
}: {
  node: NodeInfo;
  onChange: (n: NodeInfo, body: Partial<Pick<NodeInfo, "status" | "kind" | "disabledRegions">>) => Promise<void>;
  onConfirm: (action: "revoke" | "forget") => void;
}) {
  const { t, f } = useSettings();
  const { admin } = useApp();
  const off = new Set(n.disabledRegions);
  const statusClass = n.status === "active" ? (n.connected ? "good" : "warn") : n.status === "pending" ? "" : "warn";
  return (
    <div className="node-card">
      <div className="node-card-head">
        <div>
          <h3>
            <span className={`node-dot${n.connected ? " on" : ""}`} title={n.connected ? t("connected") : t("serverOffline")} />
            {n.name}
            <span className={`badge ${statusClass}`}>{t(`nodeStatus_${n.status}`)}</span>
            <span className="badge">{t(n.kind === "own" ? "kindOwn" : "kindPublic")}</span>
            {n.score !== null && n.status !== "pending" && (
              <span className={`badge ${n.score >= 70 ? "good" : "warn"}`} title={t("trustScore")}>
                {t("trustScoreShort", { n: n.score })}
              </span>
            )}
          </h3>
          <div className="small muted">
            {[n.address, n.version && `v${n.version}`, n.contact, n.connected ? t("connectedSince", { time: f.relative(n.connectedSince!, t) }) : n.lastSeenAt && t("nodeLastSeen", { time: f.relative(n.lastSeenAt, t) })]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="small muted mono">{n.fingerprint}</div>
          {n.statusReason && <div className="small error-text">{n.statusReason}</div>}
        </div>
        {admin && (
          <div className="node-actions">
            {n.status === "pending" && (
              <>
                <button className="primary-button small" onClick={() => void onChange(n, { status: "active", kind: "public" })}>
                  {t("approve")}
                </button>
                <button className="text-button small" onClick={() => void onChange(n, { status: "active", kind: "own" })}>
                  {t("approveOwn")}
                </button>
              </>
            )}
            {n.status === "active" && (
              <button className="text-button small" onClick={() => void onChange(n, { status: "suspended" })}>
                {t("suspend")}
              </button>
            )}
            {n.status === "suspended" && (
              <button className="text-button small" onClick={() => void onChange(n, { status: "active" })}>
                {t("resume")}
              </button>
            )}
            {n.status !== "revoked" && (
              <button className="text-button small danger" onClick={() => onConfirm("revoke")}>
                {n.status === "pending" ? t("refuse") : t("revoke")}
              </button>
            )}
            <button className="icon-button small danger" title={t("forget")} onClick={() => onConfirm("forget")}>
              <Trash size={14} />
            </button>
          </div>
        )}
      </div>
      {n.status !== "pending" && <TrustParts node={n} />}
      <dl className="facts">
        <dt>{t("capacity")}</dt>
        <dd>
          {[
            n.capacity.cpus && t("cpus", { n: n.capacity.cpus }),
            n.capacity.memoryBytes && t("memory", { size: f.bytes(n.capacity.memoryBytes) }),
            n.capacity.databaseBytes !== undefined && t("databaseSize", { size: f.bytes(n.capacity.databaseBytes) }),
            n.latencyMs !== null && `${Math.round(n.latencyMs)} ms`,
          ]
            .filter(Boolean)
            .join(" · ") || "—"}
        </dd>
      </dl>
      {n.regions.length > 0 ? (
        <>
          <p className="small muted">{t(n.status === "pending" ? "nodeOffers" : "nodeServes")}</p>
          <div className="country-chips">
            {n.regions.map((r) => (
              <button
                key={r.id}
                className={`country-chip${off.has(r.id) ? "" : " installed"}`}
                disabled={!admin}
                title={`${r.dumpDate ? f.mediumDate(r.dumpDate) : ""} · ${f.number(r.features)} ${t("features").toLowerCase()}${off.has(r.id) ? ` · ${t("notServed")}` : ""}`}
                onClick={() => {
                  const next = new Set(off);
                  if (next.has(r.id)) next.delete(r.id);
                  else next.add(r.id);
                  void onChange(n, { disabledRegions: [...next] });
                }}
              >
                <Flags codes={r.countries} max={2} size={11} count={false} />
                {r.name}
                {off.has(r.id) ? (
                  <span className="muted"> · {t("notServed")}</span>
                ) : (
                  n.tooBig.includes(r.id) && <span className="muted"> · {t("tooBigForScore")}</span>
                )}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="small muted">{t("nodeHoldsNothing")}</p>
      )}
    </div>
  );
}

/** The score's parts as bars, and its last 30 days. */
function TrustParts({ node: n }: { node: NodeInfo }) {
  const { t } = useSettings();
  if (n.score === null) return <p className="small muted">{t("notScoredYet")}</p>;
  const h = n.history;
  const w = 120;
  const points = h.map((d, i) => `${h.length > 1 ? (i * w) / (h.length - 1) : w / 2},${24 - (d.score * 22) / 100}`).join(" ");
  return (
    <div className="trust">
      <div className="trust-parts">
        {TRUST_PARTS.map((p) => {
          const v = n.scoreParts[p];
          return (
            <div key={p} className="trust-part" title={t(`trust_${p}Hint`)}>
              <span className="small">{t(`trust_${p}`)}</span>
              <span className="trust-bar">
                <span className={v === null || v === undefined ? "unknown" : v >= 70 ? "good" : "warn"} style={{ width: `${v ?? 100}%` }} />
              </span>
              <span className="small muted tabular">{v ?? "—"}</span>
            </div>
          );
        })}
      </div>
      {h.length > 0 && (
        <svg className="trust-history" width={w} height={26} viewBox={`0 0 ${w} 26`} role="img" aria-label={t("scoreHistory")}>
          <title>{h.map((d) => `${d.day}: ${d.score}`).join("\n")}</title>
          <line x1={0} x2={w} y1={24 - 0.7 * 22} y2={24 - 0.7 * 22} className="trust-line" />
          <polyline points={points} />
        </svg>
      )}
    </div>
  );
}

function InviteDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (i: NodeInvite) => void }) {
  const { t } = useSettings();
  const toast = useToast();
  const [kind, setKind] = useState<"own" | "public">("own");
  const [note, setNote] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={t("newInvite")} onClose={onClose}>
      <label className="field">
        {t("nodeKind")}
        <select className="text-field" value={kind} onChange={(e) => setKind(e.target.value as "own" | "public")}>
          <option value="own">{t("kindOwnLong")}</option>
          <option value="public">{t("kindPublicLong")}</option>
        </select>
      </label>
      <label className="field">
        {t("note")}
        <input className="text-field" value={note} maxLength={200} placeholder={t("inviteNotePlaceholder")} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="field">
        {t("inviteDays")}
        <input className="text-field" type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} />
      </label>
      <div className="dialog-actions">
        <button className="text-button" onClick={onClose}>
          {t("cancel")}
        </button>
        <button
          className="primary-button"
          disabled={busy || !(days >= 1 && days <= 90)}
          onClick={async () => {
            setBusy(true);
            try {
              onCreated(await api<NodeInvite>("/app/nodes/invites", { body: { kind, note, days } }));
            } catch (e) {
              toast((e as Error).message, "error");
              setBusy(false);
            }
          }}
        >
          {t("createInvite")}
        </button>
      </div>
    </Dialog>
  );
}
