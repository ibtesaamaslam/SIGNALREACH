import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export type ProspectStatus =
  | "discovered"
  | "queued"
  | "connect_sent"
  | "connected"
  | "messaged"
  | "replied"
  | "failed";

export interface ProspectMessage {
  id: string;
  direction: "outbound" | "inbound";
  kind: "connection_note" | "direct_message";
  body: string;
  sentAt: string;
  transport: "voyager" | "api-anything";
  conversationUrn?: string;
}

export interface Prospect {
  id: string;
  publicId: string;
  entityUrn?: string;
  memberId?: string;
  firstName: string;
  lastName: string;
  fullName: string;
  headline: string;
  company: string;
  location: string;
  distance: string;
  profileUrl: string;
  summary?: string;
  status: ProspectStatus;
  campaignId?: string;
  lastError?: string;
  connectedAt?: string;
  messagedAt?: string;
  enrichedAt?: string;
  createdAt: string;
  updatedAt: string;
  messages: ProspectMessage[];
}

export interface Campaign {
  id: string;
  name: string;
  searchKeywords: string;
  connectionNoteTemplate: string;
  followUpMessageTemplate: string;
  sendNoteWithInvite: boolean;
  delayMinMs: number;
  delayMaxMs: number;
  dailyLimit: number;
  sentToday: number;
  lastResetDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityEntry {
  id: string;
  at: string;
  action:
    | "session_connected"
    | "session_disconnected"
    | "search_people"
    | "enrich_profile"
    | "send_connection"
    | "send_message"
    | "campaign_step"
    | "api_anything_call"
    | "error";
  prospectId?: string;
  prospectName?: string;
  endpoint?: string;
  ok: boolean;
  statusCode?: number;
  latencyMs?: number;
  summary: string;
}

export interface OutreachStoreData {
  prospects: Prospect[];
  campaigns: Campaign[];
  activities: ActivityEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), ".data");
const DATA_FILE = path.resolve(DATA_DIR, "outreach.json");

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultCampaign(): Campaign {
  const now = new Date().toISOString();
  return {
    id: "camp_default",
    name: "Founder & Decision-Maker Outreach",
    searchKeywords: "SaaS founder CEO",
    connectionNoteTemplate:
      "Hi {{firstName}}, came across your work as {{headline}} and would love to connect.",
    followUpMessageTemplate:
      "Thanks for connecting, {{firstName}}! Curious how you're currently handling outbound client acquisition at {{company}} — happy to share a quick benchmark if useful.",
    sendNoteWithInvite: true,
    delayMinMs: 4500,
    delayMaxMs: 9500,
    dailyLimit: 25,
    sentToday: 0,
    lastResetDate: todayIsoDate(),
    createdAt: now,
    updatedAt: now,
  };
}

function ensureStore(): OutreachStoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial: OutreachStoreData = {
      prospects: [],
      campaigns: [defaultCampaign()],
      activities: [],
    };
    writeStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<OutreachStoreData>;
    const data: OutreachStoreData = {
      prospects: Array.isArray(parsed.prospects) ? parsed.prospects : [],
      campaigns:
        Array.isArray(parsed.campaigns) && parsed.campaigns.length > 0
          ? parsed.campaigns
          : [defaultCampaign()],
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    };
    const today = todayIsoDate();
    for (const c of data.campaigns) {
      if (c.lastResetDate !== today) {
        c.sentToday = 0;
        c.lastResetDate = today;
      }
    }
    return data;
  } catch {
    const fallback: OutreachStoreData = {
      prospects: [],
      campaigns: [defaultCampaign()],
      activities: [],
    };
    writeStore(fallback);
    return fallback;
  }
}

function writeStore(data: OutreachStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpFile = path.resolve(DATA_DIR, `outreach.${process.pid}.tmp`);
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, DATA_FILE);
}

export function getStore(): OutreachStoreData {
  return ensureStore();
}

export function updateStore(mutator: (data: OutreachStoreData) => void): OutreachStoreData {
  const data = ensureStore();
  mutator(data);
  if (data.activities.length > 250) {
    data.activities = data.activities.slice(0, 250);
  }
  writeStore(data);
  return data;
}

export function appendActivity(
  entry: Omit<ActivityEntry, "id" | "at">
): ActivityEntry {
  const full: ActivityEntry = {
    id: `act_${crypto.randomUUID().slice(0, 8)}`,
    at: new Date().toISOString(),
    ...entry,
  };
  updateStore((data) => {
    data.activities.unshift(full);
  });
  return full;
}

export function splitName(fullName: string): { firstName: string; lastName: string } {
  const cleaned = fullName.trim().replace(/\s+/g, " ");
  if (!cleaned) return { firstName: "", lastName: "" };
  const parts = cleaned.split(" ");
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

export function inferCompanyFromHeadline(headline: string): string {
  if (!headline) return "your team";
  const atMatch = headline.match(/\b(?:at|@)\s+([^|,•·\n]+)/i);
  if (atMatch && atMatch[1]) {
    return atMatch[1].trim();
  }
  return "your company";
}

export function renderTemplate(
  template: string,
  prospect: Pick<Prospect, "firstName" | "lastName" | "fullName" | "headline" | "company" | "location">
): string {
  return template
    .replace(/\{\{\s*firstName\s*\}\}/gi, prospect.firstName || "there")
    .replace(/\{\{\s*lastName\s*\}\}/gi, prospect.lastName || "")
    .replace(/\{\{\s*fullName\s*\}\}/gi, prospect.fullName || "")
    .replace(/\{\{\s*headline\s*\}\}/gi, prospect.headline || "your role")
    .replace(/\{\{\s*company\s*\}\}/gi, prospect.company || "your team")
    .replace(/\{\{\s*location\s*\}\}/gi, prospect.location || "")
    .replace(/\s+/g, " ")
    .trim();
}
