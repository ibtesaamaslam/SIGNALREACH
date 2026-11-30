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
  action: string;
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

export interface SessionStatus {
  connected: boolean;
  hasLiAt: boolean;
  hasJsessionId: boolean;
  updatedAt?: string;
}

export interface LinkedInOperationSpec {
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
}

export interface ApiAnythingDiagnostics {
  nodeVersion: string;
  nodeSupported: boolean;
  apiAnythingVersion: string;
  homeDir: string;
  bundledSitesCount: number;
  linkedinSpecSource: string;
  linkedinOperations: LinkedInOperationSpec[];
  recentCalls: Array<{
    at?: string;
    site: string;
    op: string;
    class: string;
    tier?: number;
    ms: number;
    write?: string;
  }>;
  mcpPrintConfig: string;
  installSteps: Array<{
    id: string;
    title: string;
    command: string;
    description: string;
  }>;
}

export interface BatchRunnerState {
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

export interface LinkedInSearchPerson {
  name: string;
  headline: string;
  location: string;
  url: string;
  publicId: string;
  distance: string;
}

export interface BootstrapPayload {
  sessionStatus: SessionStatus;
  diagnostics: ApiAnythingDiagnostics;
  store: OutreachStoreData;
  batchRunner: BatchRunnerState;
}
