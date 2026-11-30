import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  call,
  exportSite,
  listSites,
  loadSite,
  saveSite,
  search as searchCatalog,
  type CallResult,
  type Operation,
  type Site,
} from "api-anything";

const execFileAsync = promisify(execFile);

const LINKEDIN_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

function apiAnythingHome(): string {
  return process.env.API_ANYTHING_HOME || path.join(os.homedir(), ".api-anything");
}

function apiAnythingBin(): string {
  const localBin = path.resolve(process.cwd(), "node_modules", ".bin", "api-anything");
  return fs.existsSync(localBin) ? localBin : "npx";
}

async function runCli(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const bin = apiAnythingBin();
  const finalArgs = bin === "npx" ? ["-y", "api-anything", ...args] : args;
  return execFileAsync(bin, finalArgs, {
    cwd: process.cwd(),
    timeout: 25_000,
    env: { ...process.env, NO_COLOR: "1" },
  });
}

function buildReverseEngineeredWriteOps(): Operation[] {
  return [
    {
      name: "listConversations",
      description:
        "Fetch recent LinkedIn messaging threads over the Voyager Legacy Inbox API to inspect replies and existing conversation URNs.",
      request: {
        method: "GET",
        url: "https://www.linkedin.com/voyager/api/messaging/conversations?keyVersion=LEGACY_INBOX",
        headers: {
          accept: "application/vnd.linkedin.normalized+json+2.1",
          "accept-language": "en-US,en;q=0.9",
          "csrf-token": "",
          "x-restli-protocol-version": "2.0.0",
          "user-agent": LINKEDIN_USER_AGENT,
        },
      },
      slots: [
        {
          ref: "cookie:JSESSIONID",
          at: ["header:csrf-token"],
          transform: "strip-quotes",
        },
      ],
      volatile: [],
      trigger: {
        url: "https://www.linkedin.com/messaging/",
      },
      match: {
        method: "GET",
        host: "www.linkedin.com",
        path: "/voyager/api/messaging/conversations",
      },
      response: {
        format: "json",
        extract: "included[*]",
        pick: ["entityUrn", "lastActivityAt", "unreadCount", "read"],
      },
      params: [],
      readOnly: true,
      minTier: 1,
      learnedLoggedIn: true,
    } as Operation,
    {
      name: "sendConnectionRequest",
      description:
        "Send a LinkedIn connection invitation via Voyager verifyQuotaAndCreateV2 using a member's fsd_profile URN and optional personalized note (max 300 chars).",
      request: {
        method: "POST",
        url: "https://www.linkedin.com/voyager/api/voyagerRelationshipsDashMemberRelationships?action=verifyQuotaAndCreateV2&decorationId=com.linkedin.voyager.dash.deco.relationships.InvitationCreationResultWithInvitee-2",
        headers: {
          accept: "application/vnd.linkedin.normalized+json+2.1",
          "accept-language": "en-US,en;q=0.9",
          "content-type": "application/json",
          "csrf-token": "",
          "x-restli-protocol-version": "2.0.0",
          "user-agent": LINKEDIN_USER_AGENT,
        },
        body: JSON.stringify({
          invitee: {
            inviteeUnion: {
              memberProfile: "{memberProfileUrn}",
            },
          },
          customMessage: "{customMessage}",
        }),
      },
      slots: [
        {
          param: "memberProfileUrn",
          at: ["json:/invitee/inviteeUnion/memberProfile"],
        },
        {
          param: "customMessage",
          at: ["json:/customMessage"],
        },
        {
          ref: "cookie:JSESSIONID",
          at: ["header:csrf-token"],
          transform: "strip-quotes",
        },
      ],
      volatile: [],
      trigger: {
        url: "https://www.linkedin.com/in/{publicId}/",
      },
      match: {
        method: "POST",
        host: "www.linkedin.com",
        path: "/voyager/api/voyagerRelationshipsDashMemberRelationships",
      },
      response: {
        format: "json",
      },
      params: [
        {
          name: "memberProfileUrn",
          type: "string",
          required: true,
          description: "Target member profile URN, e.g. urn:li:fsd_profile:ACoAA...",
        },
        {
          name: "customMessage",
          type: "string",
          required: false,
          description: "Optional personalized connection note (up to 300 characters).",
        },
      ],
      readOnly: false,
      minTier: 1,
      learnedLoggedIn: true,
    } as Operation,
    {
      name: "sendMessage",
      description:
        "Create or send a 1:1 direct message to a LinkedIn connection over Voyager messaging/conversations?action=create.",
      request: {
        method: "POST",
        url: "https://www.linkedin.com/voyager/api/messaging/conversations?action=create&keyVersion=LEGACY_INBOX",
        headers: {
          accept: "application/json",
          "accept-language": "en-US,en;q=0.9",
          "content-type": "application/json",
          "csrf-token": "",
          "x-restli-protocol-version": "2.0.0",
          "user-agent": LINKEDIN_USER_AGENT,
        },
        body: JSON.stringify({
          conversationCreate: {
            eventCreate: {
              value: {
                "com.linkedin.voyager.messaging.create.MessageCreate": {
                  attributedBody: {
                    text: "{message}",
                    attributes: [],
                  },
                  attachments: [],
                },
              },
            },
            recipients: ["{memberId}"],
            subtype: "MEMBER_TO_MEMBER",
          },
          keyVersion: "LEGACY_INBOX",
        }),
      },
      slots: [
        {
          param: "memberId",
          at: ["json:/conversationCreate/recipients/0"],
        },
        {
          param: "message",
          at: [
            "json:/conversationCreate/eventCreate/value/com.linkedin.voyager.messaging.create.MessageCreate/attributedBody/text",
          ],
        },
        {
          ref: "cookie:JSESSIONID",
          at: ["header:csrf-token"],
          transform: "strip-quotes",
        },
      ],
      volatile: [],
      trigger: {
        url: "https://www.linkedin.com/messaging/",
      },
      match: {
        method: "POST",
        host: "www.linkedin.com",
        path: "/voyager/api/messaging/conversations",
      },
      response: {
        format: "json",
      },
      params: [
        {
          name: "memberId",
          type: "string",
          required: true,
          description: "Recipient LinkedIn profile ID (ACoAA...) extracted from entityUrn.",
        },
        {
          name: "message",
          type: "string",
          required: true,
          description: "Direct message text to deliver.",
        },
      ],
      readOnly: false,
      minTier: 1,
      learnedLoggedIn: true,
    } as Operation,
  ];
}

let specBootstrapped = false;

export function ensureLinkedInSpec(): { site: Site; source: string; path: string } {
  const resolved = loadSite("linkedin");
  if (!resolved) {
    throw new Error("Bundled api-anything LinkedIn spec not found.");
  }

  const writeOps = buildReverseEngineeredWriteOps();
  const existingNames = new Set(resolved.site.operations.map((o) => o.name));
  const missing = writeOps.filter((op) => !existingNames.has(op.name));

  if (!specBootstrapped && missing.length > 0) {
    const updated: Site = {
      ...resolved.site,
      description:
        "LinkedIn read and outreach operations over the reverse-engineered Voyager API (searchPeople, getProfile, getCompany, listConversations, sendConnectionRequest, sendMessage).",
      operations: [...resolved.site.operations, ...missing],
    };
    const savedPath = saveSite(updated);
    specBootstrapped = true;
    return { site: updated, source: "user", path: savedPath };
  }

  specBootstrapped = true;
  return { site: resolved.site, source: resolved.source, path: resolved.path };
}

interface StoredSessionFile {
  cookies?: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    expires?: number;
    httpOnly?: boolean;
    secure?: boolean;
  }>;
  updatedAt?: string;
}

function readStoredLinkedInCookies(): {
  liAt?: string;
  jsessionId?: string;
  cookieHeader: string;
  csrfToken: string;
  updatedAt?: string;
} {
  const sessionPath = path.join(apiAnythingHome(), "sessions", "linkedin.json");
  if (!fs.existsSync(sessionPath)) {
    return { cookieHeader: "", csrfToken: "" };
  }
  try {
    const raw = fs.readFileSync(sessionPath, "utf8");
    const parsed = JSON.parse(raw) as StoredSessionFile;
    const cookies = Array.isArray(parsed.cookies) ? parsed.cookies : [];
    const liAtCookie = cookies.find((c) => c.name === "li_at" && c.value);
    const jsessionCookie = cookies.find((c) => c.name === "JSESSIONID" && c.value);
    const cookiePairs = cookies
      .filter((c) => c.name && c.value)
      .map((c) => `${c.name}=${c.value}`);
    const rawJsession = jsessionCookie?.value || "";
    const csrfToken = rawJsession.replace(/^"+|"+$/g, "");
    return {
      liAt: liAtCookie?.value,
      jsessionId: jsessionCookie?.value,
      cookieHeader: cookiePairs.join("; "),
      csrfToken,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return { cookieHeader: "", csrfToken: "" };
  }
}

export function getSessionStatus(): {
  connected: boolean;
  hasLiAt: boolean;
  hasJsessionId: boolean;
  updatedAt?: string;
} {
  const stored = readStoredLinkedInCookies();
  const hasLiAt = Boolean(stored.liAt);
  const hasJsessionId = Boolean(stored.jsessionId);
  return {
    connected: hasLiAt && hasJsessionId,
    hasLiAt,
    hasJsessionId,
    updatedAt: stored.updatedAt,
  };
}

export async function saveLinkedInSession(input: {
  liAt: string;
  jsessionId: string;
}): Promise<{
  connected: boolean;
  verified: boolean;
  me?: Record<string, unknown>;
  reason?: string;
}> {
  const liAt = input.liAt.trim();
  let jsessionId = input.jsessionId.trim();
  if (!liAt || !jsessionId) {
    throw new Error("Both li_at and JSESSIONID cookie values are required.");
  }
  if (!jsessionId.startsWith('"') && !jsessionId.endsWith('"')) {
    jsessionId = `"${jsessionId}"`;
  }

  ensureLinkedInSpec();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sr-cookie-"));
  const tmpFile = path.join(tmpDir, "cookies.json");
  const expires = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;

  const cookiePayload = [
    {
      name: "li_at",
      value: liAt,
      domain: ".www.linkedin.com",
      path: "/",
      httpOnly: true,
      secure: true,
      expirationDate: expires,
    },
    {
      name: "JSESSIONID",
      value: jsessionId,
      domain: ".www.linkedin.com",
      path: "/",
      httpOnly: false,
      secure: true,
      expirationDate: expires,
    },
  ];

  try {
    fs.writeFileSync(tmpFile, JSON.stringify(cookiePayload), { mode: 0o600 });
    await runCli(["login", "linkedin", "--cookies", tmpFile]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const meRes = await call("linkedin", "getMe", {}, { maxTier: 1, callOnly: true });
  if (meRes.ok && meRes.data && typeof meRes.data === "object") {
    return {
      connected: true,
      verified: true,
      me: meRes.data as Record<string, unknown>,
    };
  }

  return {
    connected: getSessionStatus().connected,
    verified: false,
    reason:
      meRes.reason ||
      "Cookies saved to api-anything session store, but LinkedIn /voyager/api/me did not confirm an active session.",
  };
}

export async function disconnectLinkedInSession(): Promise<void> {
  try {
    await runCli(["logout", "linkedin"]);
  } catch {
    const sessionPath = path.join(apiAnythingHome(), "sessions", "linkedin.json");
    if (fs.existsSync(sessionPath)) {
      fs.unlinkSync(sessionPath);
    }
  }
}

export async function verifyLinkedInSession(): Promise<CallResult> {
  ensureLinkedInSpec();
  return call("linkedin", "getMe", {}, { maxTier: 1, callOnly: true });
}

export async function executeApiAnythingOp(
  site: string,
  op: string,
  args: Record<string, unknown>
): Promise<CallResult> {
  if (site === "linkedin") {
    ensureLinkedInSpec();
  }
  return call(site, op, args, { maxTier: 1, callOnly: true });
}

export interface LinkedInSearchPerson {
  name: string;
  headline: string;
  location: string;
  url: string;
  publicId: string;
  distance: string;
}

export async function searchLinkedInPeople(keywords: string): Promise<{
  ok: boolean;
  people: LinkedInSearchPerson[];
  rawResult: CallResult;
}> {
  ensureLinkedInSpec();
  // LinkedIn's Rest.li query breaks on commas, colons, or parentheses
  const sanitized = keywords.replace(/[(),:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!sanitized) {
    throw new Error("Enter valid search keywords (letters, numbers, spaces).");
  }
  const result = await call(
    "linkedin",
    "searchPeople",
    { keywords: sanitized },
    { maxTier: 1, callOnly: true, minIntervalMs: 1800 }
  );

  const items = Array.isArray(result.data) ? result.data : [];
  const people: LinkedInSearchPerson[] = items
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const publicId = String(item.publicId || "").trim();
      const rawUrl = String(item.url || "").trim();
      const cleanUrl = publicId
        ? `https://www.linkedin.com/in/${publicId}/`
        : rawUrl.split("?")[0] || "";
      return {
        name: String(item.name || "Unknown Member").trim(),
        headline: String(item.headline || "").trim(),
        location: String(item.location || "").trim(),
        url: cleanUrl,
        publicId,
        distance: String(item.distance || "").trim(),
      };
    })
    .filter((p) => Boolean(p.publicId));

  return { ok: result.ok, people, rawResult: result };
}

export async function enrichLinkedInProfile(publicId: string): Promise<{
  ok: boolean;
  profile?: {
    firstName: string;
    lastName: string;
    headline: string;
    summary: string;
    publicIdentifier: string;
    countryCode: string;
    entityUrn: string;
    memberId: string;
  };
  rawResult: CallResult;
}> {
  ensureLinkedInSpec();
  const cleanId = publicId.trim().replace(/^\/+|\/+$/g, "");
  const result = await call(
    "linkedin",
    "getProfile",
    { publicId: cleanId },
    { maxTier: 1, callOnly: true, minIntervalMs: 1500 }
  );
  if (!result.ok || !result.data || typeof result.data !== "object") {
    return { ok: false, rawResult: result };
  }
  const d = result.data as Record<string, unknown>;
  const entityUrn = String(d.entityUrn || "");
  const urnParts = entityUrn.split(":");
  const memberId = urnParts[urnParts.length - 1] || "";

  return {
    ok: true,
    profile: {
      firstName: String(d.firstName || ""),
      lastName: String(d.lastName || ""),
      headline: String(d.headline || ""),
      summary: String(d.summary || ""),
      publicIdentifier: String(d.publicIdentifier || cleanId),
      countryCode: String(d.countryCode || ""),
      entityUrn,
      memberId,
    },
    rawResult: result,
  };
}

export async function sendVoyagerConnectionRequest(params: {
  memberProfileUrn: string;
  customMessage?: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  endpoint: string;
  data?: unknown;
  error?: string;
}> {
  const endpoint =
    "https://www.linkedin.com/voyager/api/voyagerRelationshipsDashMemberRelationships?action=verifyQuotaAndCreateV2&decorationId=com.linkedin.voyager.dash.deco.relationships.InvitationCreationResultWithInvitee-2";
  const session = readStoredLinkedInCookies();
  if (!session.liAt || !session.csrfToken) {
    return {
      ok: false,
      statusCode: 401,
      latencyMs: 0,
      endpoint,
      error: "LinkedIn session cookies (li_at & JSESSIONID) are not connected.",
    };
  }

  const urn = params.memberProfileUrn.startsWith("urn:li:fsd_profile:")
    ? params.memberProfileUrn
    : `urn:li:fsd_profile:${params.memberProfileUrn}`;

  const payload: Record<string, unknown> = {
    invitee: {
      inviteeUnion: {
        memberProfile: urn,
      },
    },
  };

  const trimmedNote = (params.customMessage || "").trim().slice(0, 300);
  if (trimmedNote.length > 0) {
    payload.customMessage = trimmedNote;
  }

  const started = Date.now();
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      accept: "application/vnd.linkedin.normalized+json+2.1",
      "accept-language": "en-US,en;q=0.9",
      "content-type": "application/json",
      cookie: session.cookieHeader,
      "csrf-token": session.csrfToken,
      "x-restli-protocol-version": "2.0.0",
      "x-li-lang": "en_US",
      "user-agent": LINKEDIN_USER_AGENT,
      origin: "https://www.linkedin.com",
      referer: "https://www.linkedin.com/",
    },
    body: JSON.stringify(payload),
  });
  const latencyMs = Date.now() - started;

  let body: unknown = null;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  if (!res.ok) {
    const errMsg =
      typeof body === "object" && body && "message" in body
        ? String((body as Record<string, unknown>).message)
        : `LinkedIn returned HTTP ${res.status}`;
    return {
      ok: false,
      statusCode: res.status,
      latencyMs,
      endpoint,
      data: body,
      error: errMsg,
    };
  }

  return {
    ok: true,
    statusCode: res.status,
    latencyMs,
    endpoint,
    data: body,
  };
}

export async function sendVoyagerMessage(params: {
  memberId: string;
  message: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  endpoint: string;
  conversationUrn?: string;
  data?: unknown;
  error?: string;
}> {
  const endpoint =
    "https://www.linkedin.com/voyager/api/messaging/conversations?action=create&keyVersion=LEGACY_INBOX";
  const session = readStoredLinkedInCookies();
  if (!session.liAt || !session.csrfToken) {
    return {
      ok: false,
      statusCode: 401,
      latencyMs: 0,
      endpoint,
      error: "LinkedIn session cookies (li_at & JSESSIONID) are not connected.",
    };
  }

  const cleanMemberId = params.memberId
    .replace(/^urn:li:fsd_profile:/, "")
    .replace(/^urn:li:fs_miniProfile:/, "")
    .trim();

  const payload = {
    conversationCreate: {
      eventCreate: {
        originToken: crypto.randomUUID(),
        value: {
          "com.linkedin.voyager.messaging.create.MessageCreate": {
            attributedBody: {
              text: params.message.trim(),
              attributes: [],
            },
            attachments: [],
          },
        },
      },
      recipients: [cleanMemberId],
      subtype: "MEMBER_TO_MEMBER",
    },
    keyVersion: "LEGACY_INBOX",
  };

  const started = Date.now();
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      accept: "application/json",
      "accept-language": "en-US,en;q=0.9",
      "content-type": "application/json",
      cookie: session.cookieHeader,
      "csrf-token": session.csrfToken,
      "x-restli-protocol-version": "2.0.0",
      "x-li-lang": "en_US",
      "user-agent": LINKEDIN_USER_AGENT,
      origin: "https://www.linkedin.com",
      referer: "https://www.linkedin.com/messaging/",
    },
    body: JSON.stringify(payload),
  });
  const latencyMs = Date.now() - started;

  let body: unknown = null;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  if (!res.ok) {
    const errMsg =
      typeof body === "object" && body && "message" in body
        ? String((body as Record<string, unknown>).message)
        : `LinkedIn returned HTTP ${res.status}`;
    return {
      ok: false,
      statusCode: res.status,
      latencyMs,
      endpoint,
      data: body,
      error: errMsg,
    };
  }

  let conversationUrn: string | undefined;
  if (typeof body === "object" && body && "value" in body) {
    const val = (body as Record<string, unknown>).value as Record<string, unknown> | undefined;
    if (val && typeof val.conversationUrn === "string") {
      conversationUrn = val.conversationUrn;
    }
  }

  return {
    ok: true,
    statusCode: res.status,
    latencyMs,
    endpoint,
    conversationUrn,
    data: body,
  };
}

export async function getApiAnythingDiagnostics(): Promise<{
  nodeVersion: string;
  nodeSupported: boolean;
  apiAnythingVersion: string;
  homeDir: string;
  bundledSitesCount: number;
  linkedinSpecSource: string;
  linkedinOperations: Array<{
    name: string;
    method: string;
    url: string;
    readOnly: boolean;
    description: string;
    params: Array<{ name: string; required: boolean; description?: string }>;
    headers: Record<string, string>;
    bodyTemplate?: string;
    responseExtract?: string;
    responsePick?: string[];
  }>;
  recentCalls: unknown[];
  mcpPrintConfig: string;
  installSteps: Array<{
    id: string;
    title: string;
    command: string;
    description: string;
  }>;
}> {
  const { site, source } = ensureLinkedInSpec();
  const sites = listSites();

  let pkgVersion = "0.5.0";
  try {
    const pkgRaw = fs.readFileSync(
      path.resolve(process.cwd(), "node_modules", "api-anything", "package.json"),
      "utf8"
    );
    const pkg = JSON.parse(pkgRaw) as { version?: string };
    if (pkg.version) pkgVersion = pkg.version;
  } catch {
    // fallback
  }

  let mcpPrintConfig = "";
  try {
    const res = await runCli(["mcp", "--print-config"]);
    mcpPrintConfig = res.stdout.trim();
  } catch {
    mcpPrintConfig = "npx -y api-anything mcp --print-config";
  }

  let recentCalls: unknown[] = [];
  const callsPath = path.join(apiAnythingHome(), "calls.jsonl");
  if (fs.existsSync(callsPath)) {
    try {
      const lines = fs
        .readFileSync(callsPath, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .slice(-20)
        .reverse();
      recentCalls = lines.map((line) => JSON.parse(line));
    } catch {
      recentCalls = [];
    }
  }

  const versionParts = process.version.replace(/^v/, "").split(".").map(Number);
  const nodeSupported =
    versionParts[0] > 22 || (versionParts[0] === 22 && (versionParts[1] ?? 0) >= 13);

  return {
    nodeVersion: process.version,
    nodeSupported,
    apiAnythingVersion: pkgVersion,
    homeDir: apiAnythingHome(),
    bundledSitesCount: sites.length,
    linkedinSpecSource: source,
    linkedinOperations: site.operations.map((op) => ({
      name: op.name,
      method: op.request.method,
      url: op.request.url,
      readOnly: Boolean(op.readOnly),
      description: op.description || "",
      params: (op.params || []).map((p) => ({
        name: p.name,
        required: Boolean(p.required),
        description: p.description,
      })),
      headers: op.request.headers || {},
      bodyTemplate: op.request.body,
      responseExtract: op.response?.extract,
      responsePick: op.response?.pick,
    })),
    recentCalls,
    mcpPrintConfig,
    installSteps: [
      {
        id: "node",
        title: "Verify Node.js >= 22.13",
        command: "node --version",
        description: `Detected ${process.version} in runtime environment.`,
      },
      {
        id: "setup",
        title: "Connect local AI agent (optional desktop MCP)",
        command: "npx -y api-anything setup --agents claude-code --no-share",
        description:
          "Connects api-anything MCP server to your local IDE agent (claude-code, cursor, codex, gemini, vscode).",
      },
      {
        id: "login",
        title: "Import LinkedIn browser session locally",
        command: "npx -y api-anything login linkedin",
        description:
          "Imports li_at and JSESSIONID from Chrome/Brave/Arc locally into ~/.api-anything/sessions/linkedin.json.",
      },
      {
        id: "verify",
        title: "Verify Tier-1 plain HTTP call",
        command: "npx -y api-anything call hacker-news search query=sqlite",
        description: "Confirms api-anything HTTP transport without requiring a browser.",
      },
    ],
  };
}

export function getSanitizedLinkedInExport() {
  ensureLinkedInSpec();
  return exportSite("linkedin");
}

export async function searchApiAnythingRegistry(query: string) {
  return searchCatalog(query);
}
