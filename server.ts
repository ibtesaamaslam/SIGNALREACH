import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createServer as createViteServer } from "vite";
import {
  disconnectLinkedInSession,
  enrichLinkedInProfile,
  executeApiAnythingOp,
  getApiAnythingDiagnostics,
  getSanitizedLinkedInExport,
  getSessionStatus,
  saveLinkedInSession,
  searchApiAnythingRegistry,
  searchLinkedInPeople,
  sendVoyagerConnectionRequest,
  sendVoyagerMessage,
  verifyLinkedInSession,
} from "./server/linkedinEngine.ts";
import {
  appendActivity,
  getStore,
  inferCompanyFromHeadline,
  renderTemplate,
  splitName,
  updateStore,
  type Prospect,
  type ProspectStatus,
} from "./server/outreachStore.ts";

const app = express();
app.use(express.json({ limit: "1mb" }));

interface BatchRunnerState {
  running: boolean;
  stopRequested: boolean;
  action: "connect" | "message";
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
  currentProspectName: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  lastMessage: string | null;
}

const batchRunner: BatchRunnerState = {
  running: false,
  stopRequested: false,
  action: "connect",
  total: 0,
  completed: 0,
  succeeded: 0,
  failed: 0,
  currentProspectName: null,
  startedAt: null,
  finishedAt: null,
  lastMessage: null,
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomJitter(minMs: number, maxMs: number): number {
  const lo = Math.max(1500, Math.min(minMs, maxMs));
  const hi = Math.max(lo, maxMs);
  return Math.floor(lo + Math.random() * (hi - lo));
}

function extractPublicIdFromInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (!u.hostname.endsWith("linkedin.com")) return null;
      const match = u.pathname.match(/\/in\/([^/?#]+)/i);
      return match?.[1] ? decodeURIComponent(match[1]) : null;
    } catch {
      return null;
    }
  }
  const clean = trimmed.replace(/^@/, "").replace(/^\/+|\/+$/g, "");
  if (/^[a-zA-Z0-9\-_.%]+$/.test(clean)) {
    return clean;
  }
  return null;
}

async function ensureProspectEnriched(prospect: Prospect): Promise<Prospect> {
  if (prospect.entityUrn && prospect.memberId) {
    return prospect;
  }
  const enriched = await enrichLinkedInProfile(prospect.publicId);
  if (!enriched.ok || !enriched.profile) {
    throw new Error(
      enriched.rawResult.reason ||
        `Unable to resolve LinkedIn member URN for /in/${prospect.publicId}`
    );
  }
  const p = enriched.profile;
  const fullName = `${p.firstName} ${p.lastName}`.trim() || prospect.fullName;
  const company =
    prospect.company && prospect.company !== "your company" && prospect.company !== "your team"
      ? prospect.company
      : inferCompanyFromHeadline(p.headline || prospect.headline);

  let updated!: Prospect;
  updateStore((store) => {
    const target = store.prospects.find((item) => item.id === prospect.id);
    if (target) {
      target.firstName = p.firstName || target.firstName;
      target.lastName = p.lastName || target.lastName;
      target.fullName = fullName;
      target.headline = p.headline || target.headline;
      target.summary = p.summary || target.summary;
      target.company = company;
      target.entityUrn = p.entityUrn;
      target.memberId = p.memberId;
      target.enrichedAt = new Date().toISOString();
      target.updatedAt = new Date().toISOString();
      updated = { ...target };
    }
  });
  return updated || prospect;
}

async function executeConnectForProspect(
  prospectId: string,
  customTemplate?: string,
  sendNote = true
): Promise<{ ok: boolean; statusCode: number; error?: string; prospect?: Prospect }> {
  const store = getStore();
  const prospect = store.prospects.find((p) => p.id === prospectId);
  if (!prospect) {
    return { ok: false, statusCode: 404, error: "Prospect not found." };
  }

  const campaign = store.campaigns[0];
  let activeProspect = prospect;
  try {
    activeProspect = await ensureProspectEnriched(prospect);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to enrich profile URN.";
    updateStore((s) => {
      const target = s.prospects.find((p) => p.id === prospectId);
      if (target) {
        target.status = "failed";
        target.lastError = msg;
        target.updatedAt = new Date().toISOString();
      }
    });
    appendActivity({
      action: "send_connection",
      prospectId,
      prospectName: prospect.fullName,
      ok: false,
      summary: `URN lookup failed for ${prospect.fullName}: ${msg}`,
    });
    return { ok: false, statusCode: 422, error: msg };
  }

  const templateToUse =
    customTemplate !== undefined ? customTemplate : campaign?.connectionNoteTemplate || "";
  const renderedNote = sendNote ? renderTemplate(templateToUse, activeProspect).slice(0, 300) : "";

  const res = await sendVoyagerConnectionRequest({
    memberProfileUrn: activeProspect.entityUrn || activeProspect.memberId || activeProspect.publicId,
    customMessage: renderedNote,
  });

  let updatedProspect: Prospect | undefined;
  updateStore((s) => {
    const target = s.prospects.find((p) => p.id === prospectId);
    if (target) {
      if (res.ok) {
        target.status = "connect_sent";
        target.lastError = undefined;
        target.connectedAt = new Date().toISOString();
        if (renderedNote) {
          target.messages.push({
            id: `msg_${crypto.randomUUID().slice(0, 8)}`,
            direction: "outbound",
            kind: "connection_note",
            body: renderedNote,
            sentAt: new Date().toISOString(),
            transport: "voyager",
          });
        }
      } else {
        target.status = "failed";
        target.lastError = res.error || `HTTP ${res.statusCode}`;
      }
      target.updatedAt = new Date().toISOString();
      updatedProspect = { ...target };
    }
    if (res.ok && s.campaigns[0]) {
      s.campaigns[0].sentToday += 1;
      s.campaigns[0].updatedAt = new Date().toISOString();
    }
  });

  appendActivity({
    action: "send_connection",
    prospectId,
    prospectName: activeProspect.fullName,
    endpoint: "/voyager/api/voyagerRelationshipsDashMemberRelationships?action=verifyQuotaAndCreateV2",
    ok: res.ok,
    statusCode: res.statusCode,
    latencyMs: res.latencyMs,
    summary: res.ok
      ? `Connection invite sent to ${activeProspect.fullName}${renderedNote ? " with personalized note" : ""}`
      : `Connection invite failed for ${activeProspect.fullName}: ${res.error}`,
  });

  return { ok: res.ok, statusCode: res.statusCode, error: res.error, prospect: updatedProspect };
}

async function executeMessageForProspect(
  prospectId: string,
  customTemplate?: string
): Promise<{ ok: boolean; statusCode: number; error?: string; prospect?: Prospect }> {
  const store = getStore();
  const prospect = store.prospects.find((p) => p.id === prospectId);
  if (!prospect) {
    return { ok: false, statusCode: 404, error: "Prospect not found." };
  }

  const campaign = store.campaigns[0];
  let activeProspect = prospect;
  try {
    activeProspect = await ensureProspectEnriched(prospect);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to enrich profile URN.";
    updateStore((s) => {
      const target = s.prospects.find((p) => p.id === prospectId);
      if (target) {
        target.lastError = msg;
        target.updatedAt = new Date().toISOString();
      }
    });
    return { ok: false, statusCode: 422, error: msg };
  }

  const templateToUse =
    customTemplate !== undefined ? customTemplate : campaign?.followUpMessageTemplate || "";
  const renderedMessage = renderTemplate(templateToUse, activeProspect);
  if (!renderedMessage) {
    return { ok: false, statusCode: 400, error: "Message body cannot be empty." };
  }

  const targetId = activeProspect.memberId || activeProspect.entityUrn || activeProspect.publicId;
  const res = await sendVoyagerMessage({
    memberId: targetId,
    message: renderedMessage,
  });

  let updatedProspect: Prospect | undefined;
  updateStore((s) => {
    const target = s.prospects.find((p) => p.id === prospectId);
    if (target) {
      if (res.ok) {
        target.status = "messaged";
        target.lastError = undefined;
        target.messagedAt = new Date().toISOString();
        target.messages.push({
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          direction: "outbound",
          kind: "direct_message",
          body: renderedMessage,
          sentAt: new Date().toISOString(),
          transport: "voyager",
          conversationUrn: res.conversationUrn,
        });
      } else {
        target.lastError = res.error || `HTTP ${res.statusCode}`;
      }
      target.updatedAt = new Date().toISOString();
      updatedProspect = { ...target };
    }
    if (res.ok && s.campaigns[0]) {
      s.campaigns[0].sentToday += 1;
      s.campaigns[0].updatedAt = new Date().toISOString();
    }
  });

  appendActivity({
    action: "send_message",
    prospectId,
    prospectName: activeProspect.fullName,
    endpoint: "/voyager/api/messaging/conversations?action=create",
    ok: res.ok,
    statusCode: res.statusCode,
    latencyMs: res.latencyMs,
    summary: res.ok
      ? `Direct message delivered to ${activeProspect.fullName}`
      : `Direct message failed for ${activeProspect.fullName}: ${res.error}`,
  });

  return { ok: res.ok, statusCode: res.statusCode, error: res.error, prospect: updatedProspect };
}

// --- API Routes ---

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/bootstrap", async (_req, res) => {
  try {
    const [diagnostics, store] = await Promise.all([
      getApiAnythingDiagnostics(),
      Promise.resolve(getStore()),
    ]);
    const sessionStatus = getSessionStatus();
    res.json({
      sessionStatus,
      diagnostics,
      store,
      batchRunner,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to load workspace state.",
    });
  }
});

app.post("/api/session/cookies", async (req, res) => {
  try {
    const liAt = typeof req.body?.liAt === "string" ? req.body.liAt : "";
    const jsessionId = typeof req.body?.jsessionId === "string" ? req.body.jsessionId : "";
    const result = await saveLinkedInSession({ liAt, jsessionId });
    appendActivity({
      action: "session_connected",
      endpoint: "/voyager/api/me",
      ok: result.verified,
      summary: result.verified
        ? `LinkedIn session verified for ${String(result.me?.firstName || "")} ${String(result.me?.lastName || "")}`.trim()
        : `LinkedIn session cookies saved (${result.reason || "unverified"})`,
    });
    res.json({
      sessionStatus: getSessionStatus(),
      verified: result.verified,
      me: result.me,
      reason: result.reason,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Invalid cookie payload.",
    });
  }
});

app.post("/api/session/verify", async (_req, res) => {
  try {
    const result = await verifyLinkedInSession();
    appendActivity({
      action: "session_connected",
      endpoint: "/voyager/api/me",
      ok: result.ok,
      latencyMs: result.ms,
      summary: result.ok
        ? "LinkedIn Voyager /me verified active session"
        : `Session verification failed: ${result.reason || result.class}`,
    });
    res.json({
      sessionStatus: getSessionStatus(),
      ok: result.ok,
      me: result.ok ? result.data : undefined,
      reason: result.reason,
      ms: result.ms,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Verification error.",
    });
  }
});

app.post("/api/session/disconnect", async (_req, res) => {
  await disconnectLinkedInSession();
  appendActivity({
    action: "session_disconnected",
    ok: true,
    summary: "LinkedIn session cookies cleared from api-anything store.",
  });
  res.json({ sessionStatus: getSessionStatus() });
});

app.post("/api/linkedin/search-people", async (req, res) => {
  try {
    const keywords = typeof req.body?.keywords === "string" ? req.body.keywords : "";
    if (!keywords.trim()) {
      res.status(400).json({ error: "Search keywords are required." });
      return;
    }
    const result = await searchLinkedInPeople(keywords);
    appendActivity({
      action: "search_people",
      endpoint: "/voyager/api/search/dash/clusters",
      ok: result.ok,
      latencyMs: result.rawResult.ms,
      summary: result.ok
        ? `Found ${result.people.length} LinkedIn profiles for "${keywords}"`
        : `People search failed: ${result.rawResult.reason || result.rawResult.class}`,
    });
    res.json({
      ok: result.ok,
      people: result.people,
      ms: result.rawResult.ms,
      reason: result.rawResult.reason,
      next: result.rawResult.next,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Search failed.",
    });
  }
});

app.post("/api/prospects/import", (req, res) => {
  try {
    const incoming = Array.isArray(req.body?.prospects) ? req.body.prospects : [];
    const rawText = typeof req.body?.rawUrls === "string" ? req.body.rawUrls : "";

    const parsedItems: Array<{
      publicId: string;
      fullName: string;
      headline: string;
      company: string;
      location: string;
      distance: string;
      profileUrl: string;
    }> = [];

    for (const item of incoming) {
      if (!item || typeof item !== "object") continue;
      const publicId = extractPublicIdFromInput(
        String(item.publicId || item.url || item.profileUrl || "")
      );
      if (!publicId) continue;
      const fullName = String(item.name || item.fullName || publicId).trim();
      const headline = String(item.headline || "").trim();
      const company = String(item.company || inferCompanyFromHeadline(headline)).trim();
      parsedItems.push({
        publicId,
        fullName,
        headline,
        company,
        location: String(item.location || "").trim(),
        distance: String(item.distance || "").trim(),
        profileUrl: `https://www.linkedin.com/in/${publicId}/`,
      });
    }

    if (rawText.trim()) {
      const lines = rawText
        .split(/\r?\n/)
        .map((l: string) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        const cols = line.split(",").map((c: string) => c.trim());
        const firstCol = cols[0] || "";
        const urlCol = cols.find((c: string) => /linkedin\.com\/in\//i.test(c)) || firstCol;
        const publicId = extractPublicIdFromInput(urlCol);
        if (!publicId) continue;
        const fullName =
          cols[1] && !/linkedin\.com/i.test(cols[1]) ? cols[1] : publicId.replace(/-/g, " ");
        const headline = cols[2] || "";
        const company = cols[3] || inferCompanyFromHeadline(headline);
        parsedItems.push({
          publicId,
          fullName,
          headline,
          company,
          location: cols[4] || "",
          distance: "",
          profileUrl: `https://www.linkedin.com/in/${publicId}/`,
        });
      }
    }

    if (parsedItems.length === 0) {
      res.status(400).json({ error: "No valid LinkedIn profile URLs or public IDs found." });
      return;
    }

    let addedCount = 0;
    let updatedCount = 0;
    const now = new Date().toISOString();

    const updatedStore = updateStore((store) => {
      for (const item of parsedItems) {
        const existing = store.prospects.find(
          (p) => p.publicId.toLowerCase() === item.publicId.toLowerCase()
        );
        if (existing) {
          if (item.headline && !existing.headline) existing.headline = item.headline;
          if (item.location && !existing.location) existing.location = item.location;
          if (item.distance && !existing.distance) existing.distance = item.distance;
          existing.updatedAt = now;
          updatedCount += 1;
        } else {
          const { firstName, lastName } = splitName(item.fullName);
          store.prospects.unshift({
            id: `pros_${crypto.randomUUID().slice(0, 8)}`,
            publicId: item.publicId,
            firstName: firstName || item.publicId,
            lastName,
            fullName: item.fullName,
            headline: item.headline,
            company: item.company,
            location: item.location,
            distance: item.distance,
            profileUrl: item.profileUrl,
            status: "discovered",
            campaignId: store.campaigns[0]?.id,
            createdAt: now,
            updatedAt: now,
            messages: [],
          });
          addedCount += 1;
        }
      }
    });

    res.json({
      addedCount,
      updatedCount,
      prospects: updatedStore.prospects,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Import failed.",
    });
  }
});

app.post("/api/prospects/:id/enrich", async (req, res) => {
  const store = getStore();
  const prospect = store.prospects.find((p) => p.id === req.params.id);
  if (!prospect) {
    res.status(404).json({ error: "Prospect not found." });
    return;
  }
  try {
    const updated = await ensureProspectEnriched(prospect);
    appendActivity({
      action: "enrich_profile",
      prospectId: updated.id,
      prospectName: updated.fullName,
      endpoint: "/voyager/api/identity/dash/profiles",
      ok: true,
      summary: `Resolved URN ${updated.entityUrn || updated.memberId} for ${updated.fullName}`,
    });
    res.json({ ok: true, prospect: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Enrichment failed.";
    appendActivity({
      action: "enrich_profile",
      prospectId: prospect.id,
      prospectName: prospect.fullName,
      endpoint: "/voyager/api/identity/dash/profiles",
      ok: false,
      summary: `Profile enrichment failed for ${prospect.fullName}: ${msg}`,
    });
    res.status(422).json({ ok: false, error: msg });
  }
});

app.patch("/api/prospects/:id", (req, res) => {
  const allowedStatuses: ProspectStatus[] = [
    "discovered",
    "queued",
    "connect_sent",
    "connected",
    "messaged",
    "replied",
    "failed",
  ];
  let updated: Prospect | undefined;
  updateStore((store) => {
    const target = store.prospects.find((p) => p.id === req.params.id);
    if (!target) return;
    if (
      typeof req.body?.status === "string" &&
      allowedStatuses.includes(req.body.status as ProspectStatus)
    ) {
      target.status = req.body.status as ProspectStatus;
      target.lastError = undefined;
    }
    if (typeof req.body?.company === "string") {
      target.company = req.body.company.trim();
    }
    if (typeof req.body?.firstName === "string") {
      target.firstName = req.body.firstName.trim();
    }
    target.updatedAt = new Date().toISOString();
    updated = { ...target };
  });
  if (!updated) {
    res.status(404).json({ error: "Prospect not found." });
    return;
  }
  res.json({ prospect: updated });
});

app.delete("/api/prospects/:id", (req, res) => {
  const store = updateStore((s) => {
    s.prospects = s.prospects.filter((p) => p.id !== req.params.id);
  });
  res.json({ prospects: store.prospects });
});

app.post("/api/outreach/connect", async (req, res) => {
  const prospectId = typeof req.body?.prospectId === "string" ? req.body.prospectId : "";
  const customNote = typeof req.body?.customNote === "string" ? req.body.customNote : undefined;
  const sendNote = req.body?.sendNote !== false;
  if (!prospectId) {
    res.status(400).json({ error: "prospectId is required." });
    return;
  }
  const result = await executeConnectForProspect(prospectId, customNote, sendNote);
  res.status(result.ok ? 200 : result.statusCode || 400).json({
    ...result,
    store: getStore(),
  });
});

app.post("/api/outreach/message", async (req, res) => {
  const prospectId = typeof req.body?.prospectId === "string" ? req.body.prospectId : "";
  const message = typeof req.body?.message === "string" ? req.body.message : undefined;
  if (!prospectId) {
    res.status(400).json({ error: "prospectId is required." });
    return;
  }
  const result = await executeMessageForProspect(prospectId, message);
  res.status(result.ok ? 200 : result.statusCode || 400).json({
    ...result,
    store: getStore(),
  });
});

app.post("/api/outreach/batch", (req, res) => {
  if (batchRunner.running) {
    res.status(409).json({ error: "An outreach batch is already running." });
    return;
  }
  const action = req.body?.action === "message" ? "message" : "connect";
  const prospectIds = Array.isArray(req.body?.prospectIds)
    ? req.body.prospectIds.filter((id: unknown): id is string => typeof id === "string")
    : [];

  if (prospectIds.length === 0) {
    res.status(400).json({ error: "Select at least one prospect to run." });
    return;
  }

  const sessionStatus = getSessionStatus();
  if (!sessionStatus.connected) {
    res.status(401).json({
      error: "Connect your LinkedIn session cookies (li_at & JSESSIONID) before running outreach.",
    });
    return;
  }

  const store = getStore();
  const campaign = store.campaigns[0];

  batchRunner.running = true;
  batchRunner.stopRequested = false;
  batchRunner.action = action;
  batchRunner.total = prospectIds.length;
  batchRunner.completed = 0;
  batchRunner.succeeded = 0;
  batchRunner.failed = 0;
  batchRunner.currentProspectName = null;
  batchRunner.startedAt = new Date().toISOString();
  batchRunner.finishedAt = null;
  batchRunner.lastMessage = `Started ${action} batch for ${prospectIds.length} prospects.`;

  void (async () => {
    try {
      for (let i = 0; i < prospectIds.length; i += 1) {
        if (batchRunner.stopRequested) {
          batchRunner.lastMessage = "Batch stopped by operator.";
          break;
        }
        const currentStore = getStore();
        const activeCampaign = currentStore.campaigns[0];
        if (activeCampaign && activeCampaign.sentToday >= activeCampaign.dailyLimit) {
          batchRunner.lastMessage = `Daily safety cap (${activeCampaign.dailyLimit}) reached.`;
          break;
        }

        const pid = prospectIds[i];
        const prospect = currentStore.prospects.find((p) => p.id === pid);
        if (!prospect) {
          batchRunner.completed += 1;
          continue;
        }

        batchRunner.currentProspectName = prospect.fullName;
        const result =
          action === "connect"
            ? await executeConnectForProspect(
                pid,
                activeCampaign?.connectionNoteTemplate,
                activeCampaign?.sendNoteWithInvite ?? true
              )
            : await executeMessageForProspect(pid, activeCampaign?.followUpMessageTemplate);

        batchRunner.completed += 1;
        if (result.ok) {
          batchRunner.succeeded += 1;
          batchRunner.lastMessage = `${action === "connect" ? "Connected" : "Messaged"} ${prospect.fullName}`;
        } else {
          batchRunner.failed += 1;
          batchRunner.lastMessage = `Failed on ${prospect.fullName}: ${result.error || "Unknown error"}`;
          if (result.statusCode === 429 || result.statusCode === 401 || result.statusCode === 403) {
            batchRunner.lastMessage = `Stopped automatically on HTTP ${result.statusCode} to protect LinkedIn account.`;
            break;
          }
        }

        if (i < prospectIds.length - 1 && !batchRunner.stopRequested) {
          const delay = randomJitter(
            campaign?.delayMinMs ?? 4500,
            campaign?.delayMaxMs ?? 9500
          );
          await sleep(delay);
        }
      }
    } finally {
      batchRunner.running = false;
      batchRunner.currentProspectName = null;
      batchRunner.finishedAt = new Date().toISOString();
    }
  })();

  res.json({ batchRunner });
});

app.get("/api/outreach/batch-status", (_req, res) => {
  res.json({
    batchRunner,
    store: getStore(),
  });
});

app.post("/api/outreach/batch-stop", (_req, res) => {
  batchRunner.stopRequested = true;
  res.json({ batchRunner });
});

app.patch("/api/campaigns/:id", (req, res) => {
  const updatedStore = updateStore((store) => {
    const campaign = store.campaigns.find((c) => c.id === req.params.id);
    if (!campaign) return;
    if (typeof req.body?.name === "string") campaign.name = req.body.name.trim();
    if (typeof req.body?.searchKeywords === "string") {
      campaign.searchKeywords = req.body.searchKeywords;
    }
    if (typeof req.body?.connectionNoteTemplate === "string") {
      campaign.connectionNoteTemplate = req.body.connectionNoteTemplate;
    }
    if (typeof req.body?.followUpMessageTemplate === "string") {
      campaign.followUpMessageTemplate = req.body.followUpMessageTemplate;
    }
    if (typeof req.body?.sendNoteWithInvite === "boolean") {
      campaign.sendNoteWithInvite = req.body.sendNoteWithInvite;
    }
    if (typeof req.body?.delayMinMs === "number" && req.body.delayMinMs >= 1500) {
      campaign.delayMinMs = req.body.delayMinMs;
    }
    if (typeof req.body?.delayMaxMs === "number" && req.body.delayMaxMs >= campaign.delayMinMs) {
      campaign.delayMaxMs = req.body.delayMaxMs;
    }
    if (typeof req.body?.dailyLimit === "number" && req.body.dailyLimit >= 1 && req.body.dailyLimit <= 100) {
      campaign.dailyLimit = Math.round(req.body.dailyLimit);
    }
    campaign.updatedAt = new Date().toISOString();
  });
  res.json({ campaigns: updatedStore.campaigns });
});

app.post("/api/api-anything/call", async (req, res) => {
  try {
    const site = typeof req.body?.site === "string" ? req.body.site.trim() : "";
    const op = typeof req.body?.op === "string" ? req.body.op.trim() : "";
    const args =
      req.body?.args && typeof req.body.args === "object"
        ? (req.body.args as Record<string, unknown>)
        : {};
    if (!site || !op) {
      res.status(400).json({ error: "site and op are required." });
      return;
    }
    const result = await executeApiAnythingOp(site, op, args);
    appendActivity({
      action: "api_anything_call",
      endpoint: `${site}.${op}`,
      ok: result.ok,
      latencyMs: result.ms,
      summary: result.ok
        ? `api-anything call ${site}.${op} succeeded (tier ${result.tier ?? 1})`
        : `api-anything call ${site}.${op} returned ${result.class}: ${result.reason || ""}`,
    });
    res.json({ result });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "api-anything call failed.",
    });
  }
});

app.get("/api/api-anything/export", (_req, res) => {
  try {
    res.json(getSanitizedLinkedInExport());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Export failed.",
    });
  }
});

app.get("/api/api-anything/catalog", async (req, res) => {
  try {
    const q = typeof req.query?.q === "string" ? req.query.q : "linkedin";
    const result = await searchApiAnythingRegistry(q);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Registry search failed.",
    });
  }
});

async function startServer() {
  const PORT = 3000;
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.resolve(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SignalReach server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
