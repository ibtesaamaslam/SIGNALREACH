import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  MessageSquare,
  Play,
  Send,
  Square,
  UserPlus,
} from "lucide-react";
import type {
  ActivityEntry,
  BatchRunnerState,
  Campaign,
  Prospect,
  ProspectStatus,
  SessionStatus,
} from "../types.ts";

interface OutreachWorkspaceProps {
  prospects: Prospect[];
  campaign: Campaign;
  activities: ActivityEntry[];
  sessionStatus: SessionStatus;
  batchRunner: BatchRunnerState;
  onRefresh: () => Promise<void>;
  onOpenSessionModal: () => void;
  onOpenClientsTab: () => void;
}

function renderPreview(template: string, prospect?: Prospect): string {
  const p = prospect || {
    firstName: "Elena",
    lastName: "Rostova",
    fullName: "Elena Rostova",
    headline: "VP of Growth at Northstar Systems",
    company: "Northstar Systems",
    location: "San Francisco",
  };
  return template
    .replace(/\{\{\s*firstName\s*\}\}/gi, p.firstName || "there")
    .replace(/\{\{\s*lastName\s*\}\}/gi, p.lastName || "")
    .replace(/\{\{\s*fullName\s*\}\}/gi, p.fullName || "")
    .replace(/\{\{\s*headline\s*\}\}/gi, p.headline || "your role")
    .replace(/\{\{\s*company\s*\}\}/gi, p.company || "your team")
    .replace(/\{\{\s*location\s*\}\}/gi, p.location || "")
    .replace(/\s+/g, " ")
    .trim();
}

function statusLabel(status: ProspectStatus): { text: string; tone: string } {
  switch (status) {
    case "discovered":
      return { text: "Discovered", tone: "text-slate-600" };
    case "queued":
      return { text: "Queued", tone: "text-blue-700" };
    case "connect_sent":
      return { text: "Invite Sent", tone: "text-amber-700" };
    case "connected":
      return { text: "Connected", tone: "text-emerald-700" };
    case "messaged":
      return { text: "Messaged", tone: "text-emerald-700" };
    case "replied":
      return { text: "Replied", tone: "text-emerald-800 font-semibold" };
    case "failed":
      return { text: "Failed", tone: "text-rose-700" };
  }
}

export function OutreachWorkspace({
  prospects,
  campaign,
  activities,
  sessionStatus,
  batchRunner,
  onRefresh,
  onOpenSessionModal,
  onOpenClientsTab,
}: OutreachWorkspaceProps) {
  const [noteTemplate, setNoteTemplate] = useState(campaign.connectionNoteTemplate);
  const [messageTemplate, setMessageTemplate] = useState(campaign.followUpMessageTemplate);
  const [sendNoteWithInvite, setSendNoteWithInvite] = useState(campaign.sendNoteWithInvite);
  const [delayMinMs, setDelayMinMs] = useState(campaign.delayMinMs);
  const [delayMaxMs, setDelayMaxMs] = useState(campaign.delayMaxMs);
  const [dailyLimit, setDailyLimit] = useState(campaign.dailyLimit);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [campaignSavedMsg, setCampaignSavedMsg] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    setNoteTemplate(campaign.connectionNoteTemplate);
    setMessageTemplate(campaign.followUpMessageTemplate);
    setSendNoteWithInvite(campaign.sendNoteWithInvite);
    setDelayMinMs(campaign.delayMinMs);
    setDelayMaxMs(campaign.delayMaxMs);
    setDailyLimit(campaign.dailyLimit);
  }, [campaign]);

  const previewTarget =
    prospects.find((p) => selectedIds.includes(p.id)) || prospects[0];
  const renderedNote = renderPreview(noteTemplate, previewTarget);
  const renderedMessage = renderPreview(messageTemplate, previewTarget);

  const totalProspects = prospects.length;
  const invitedCount = prospects.filter((p) =>
    ["connect_sent", "connected", "messaged", "replied"].includes(p.status)
  ).length;
  const messagedCount = prospects.filter((p) =>
    ["messaged", "replied"].includes(p.status)
  ).length;

  async function handleSaveTemplates(e: React.FormEvent) {
    e.preventDefault();
    setSavingCampaign(true);
    setCampaignSavedMsg(null);
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campaign.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionNoteTemplate: noteTemplate,
          followUpMessageTemplate: messageTemplate,
          sendNoteWithInvite,
          delayMinMs: Number(delayMinMs),
          delayMaxMs: Number(delayMaxMs),
          dailyLimit: Number(dailyLimit),
        }),
      });
      if (res.ok) {
        await onRefresh();
        setCampaignSavedMsg("Sequence settings saved.");
      }
    } finally {
      setSavingCampaign(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectByFilter(kind: "uninvited" | "ready_to_message" | "clear") {
    if (kind === "clear") {
      setSelectedIds([]);
      return;
    }
    if (kind === "uninvited") {
      setSelectedIds(
        prospects
          .filter((p) => p.status === "discovered" || p.status === "queued" || p.status === "failed")
          .map((p) => p.id)
      );
      return;
    }
    setSelectedIds(
      prospects
        .filter((p) => p.status === "connect_sent" || p.status === "connected")
        .map((p) => p.id)
    );
  }

  async function handleSingleConnect(prospect: Prospect) {
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    setBusyRowId(prospect.id);
    setActionFeedback(null);
    try {
      const res = await fetch("/api/outreach/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId: prospect.id,
          customNote: noteTemplate,
          sendNote: sendNoteWithInvite,
        }),
      });
      const data = await res.json();
      await onRefresh();
      setActionFeedback({
        ok: Boolean(data.ok),
        text: data.ok
          ? `Connection invite sent to ${prospect.fullName}.`
          : data.error || `Failed to invite ${prospect.fullName}.`,
      });
    } finally {
      setBusyRowId(null);
    }
  }

  async function handleSingleMessage(prospect: Prospect) {
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    setBusyRowId(prospect.id);
    setActionFeedback(null);
    try {
      const res = await fetch("/api/outreach/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId: prospect.id,
          message: messageTemplate,
        }),
      });
      const data = await res.json();
      await onRefresh();
      setActionFeedback({
        ok: Boolean(data.ok),
        text: data.ok
          ? `Direct message sent to ${prospect.fullName}.`
          : data.error || `Failed to message ${prospect.fullName}.`,
      });
    } finally {
      setBusyRowId(null);
    }
  }

  async function handleStartBatch(action: "connect" | "message") {
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    if (selectedIds.length === 0) {
      setActionFeedback({
        ok: false,
        text: "Select one or more clients from the queue before running a batch.",
      });
      return;
    }
    setActionFeedback(null);
    const res = await fetch("/api/outreach/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        prospectIds: selectedIds,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setActionFeedback({ ok: false, text: data.error || "Could not start batch." });
      return;
    }
    await onRefresh();
  }

  async function handleStopBatch() {
    await fetch("/api/outreach/batch-stop", { method: "POST" });
    await onRefresh();
  }

  function insertToken(target: "note" | "message", token: string) {
    if (target === "note") {
      setNoteTemplate((prev) => `${prev}${prev.endsWith(" ") || prev === "" ? "" : " "}${token}`);
    } else {
      setMessageTemplate((prev) => `${prev}${prev.endsWith(" ") || prev === "" ? "" : " "}${token}`);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">Clients in Pipeline</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {totalProspects}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">Invites Sent</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {invitedCount}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">Direct Messages Sent</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {messagedCount}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">Daily Safety Quota</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {campaign.sentToday} <span className="text-sm font-normal text-slate-500">/ {campaign.dailyLimit}</span>
          </div>
        </div>
      </div>

      {/* Main Two-Column Outreach Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Sequence & Template Builder */}
        <form
          onSubmit={handleSaveTemplates}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Outreach Sequence</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Step 1 sends connection invites · Step 2 sends 1:1 follow-up messages
              </p>
            </div>
            <button
              type="submit"
              disabled={savingCampaign}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {savingCampaign ? "Saving..." : "Save Sequence"}
            </button>
          </div>

          {campaignSavedMsg && (
            <div className="text-xs text-emerald-700 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" />
              <span>{campaignSavedMsg}</span>
            </div>
          )}

          {/* Step 1: Connection Request */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="note-template"
                className="text-xs font-semibold text-slate-800"
              >
                01. Connection Request Note
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendNoteWithInvite}
                  onChange={(e) => setSendNoteWithInvite(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Include note
              </label>
            </div>

            <textarea
              id="note-template"
              rows={3}
              disabled={!sendNoteWithInvite}
              value={noteTemplate}
              onChange={(e) => setNoteTemplate(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-400"
            />

            <div className="flex items-center justify-between text-xs text-slate-500">
              <div className="flex items-center gap-1.5">
                {["{{firstName}}", "{{company}}", "{{headline}}"].map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    disabled={!sendNoteWithInvite}
                    onClick={() => insertToken("note", tok)}
                    className="px-2 py-0.5 font-mono text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded disabled:opacity-40"
                  >
                    {tok}
                  </button>
                ))}
              </div>
              <span
                className={`font-mono tabular-nums ${
                  renderedNote.length > 300 ? "text-rose-700 font-semibold" : "text-slate-500"
                }`}
              >
                {renderedNote.length} / 300 chars
              </span>
            </div>

            {sendNoteWithInvite && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
                <span className="text-slate-500">
                  Preview ({previewTarget ? previewTarget.fullName : "Sample"}):{" "}
                </span>
                {renderedNote || "—"}
              </div>
            )}
          </div>

          {/* Step 2: Direct Message */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <label
              htmlFor="msg-template"
              className="block text-xs font-semibold text-slate-800"
            >
              02. Direct Follow-up Message
            </label>

            <textarea
              id="msg-template"
              rows={4}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />

            <div className="flex items-center justify-between text-xs text-slate-500">
              <div className="flex items-center gap-1.5">
                {["{{firstName}}", "{{company}}", "{{headline}}"].map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => insertToken("message", tok)}
                    className="px-2 py-0.5 font-mono text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded"
                  >
                    {tok}
                  </button>
                ))}
              </div>
              <span className="font-mono tabular-nums">{renderedMessage.length} chars</span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
              <span className="text-slate-500">
                Preview ({previewTarget ? previewTarget.fullName : "Sample"}):{" "}
              </span>
              {renderedMessage || "—"}
            </div>
          </div>

          {/* Safety Pacing */}
          <div className="pt-4 border-t border-slate-200 grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="delay-min" className="block text-[11px] font-medium text-slate-600 mb-1">
                Min delay (ms)
              </label>
              <input
                id="delay-min"
                type="number"
                min={1500}
                step={500}
                value={delayMinMs}
                onChange={(e) => setDelayMinMs(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="delay-max" className="block text-[11px] font-medium text-slate-600 mb-1">
                Max delay (ms)
              </label>
              <input
                id="delay-max"
                type="number"
                min={2000}
                step={500}
                value={delayMaxMs}
                onChange={(e) => setDelayMaxMs(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="daily-limit" className="block text-[11px] font-medium text-slate-600 mb-1">
                Daily cap
              </label>
              <input
                id="daily-limit"
                type="number"
                min={1}
                max={100}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md"
              />
            </div>
          </div>
        </form>

        {/* Right: Queue & Activity Execution */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Outreach Queue</h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {selectedIds.length} selected · Paced via Voyager HTTP with randomized jitter
                </p>
              </div>
              <div className="flex items-center gap-2">
                {batchRunner.running ? (
                  <button
                    type="button"
                    onClick={handleStopBatch}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-rose-700 rounded-lg hover:bg-rose-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop Batch ({batchRunner.completed}/{batchRunner.total})
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStartBatch("connect")}
                      disabled={selectedIds.length === 0}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Connect Selected
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartBatch("message")}
                      disabled={selectedIds.length === 0}
                      className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Message Selected
                    </button>
                  </>
                )}
              </div>
            </div>

            {batchRunner.running && (
              <div className="px-6 py-3 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-4 text-xs text-blue-900">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    Running {batchRunner.action === "connect" ? "connection requests" : "direct messages"}
                    {batchRunner.currentProspectName ? ` · Current: ${batchRunner.currentProspectName}` : ""}
                  </span>
                </div>
                <span className="font-mono tabular-nums">
                  {batchRunner.completed} / {batchRunner.total} ({batchRunner.succeeded} ok, {batchRunner.failed} failed)
                </span>
              </div>
            )}

            {!batchRunner.running && batchRunner.lastMessage && (
              <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 flex items-center justify-between">
                <span>Last batch: {batchRunner.lastMessage}</span>
                {batchRunner.finishedAt && (
                  <span className="font-mono text-slate-400 tabular-nums">
                    {new Date(batchRunner.finishedAt).toLocaleTimeString()}
                  </span>
                )}
              </div>
            )}

            {actionFeedback && (
              <div
                className={`px-6 py-3 border-b text-xs flex items-center gap-2 ${
                  actionFeedback.ok
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-rose-50 border-rose-200 text-rose-800"
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{actionFeedback.text}</span>
              </div>
            )}

            {prospects.length > 0 && (
              <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-3 text-xs">
                <span className="text-slate-500">Quick select:</span>
                <button
                  type="button"
                  onClick={() => selectByFilter("uninvited")}
                  className="text-blue-700 hover:underline font-medium"
                >
                  Uninvited
                </button>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => selectByFilter("ready_to_message")}
                  className="text-blue-700 hover:underline font-medium"
                >
                  Invited / Connected
                </button>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => selectByFilter("clear")}
                  className="text-slate-600 hover:underline"
                >
                  Clear
                </button>
              </div>
            )}

            {prospects.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm font-medium text-slate-900">No clients in your outreach queue yet</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Grab clients directly from LinkedIn People Search or paste LinkedIn profile URLs in the Clients tab to queue connection requests and direct messages.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={onOpenClientsTab}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 inline-flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Grab Clients from LinkedIn
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 max-h-[420px] overflow-y-auto">
                {prospects.map((prospect) => {
                  const st = statusLabel(prospect.status);
                  const isBusy = busyRowId === prospect.id;
                  const checked = selectedIds.includes(prospect.id);
                  return (
                    <div
                      key={prospect.id}
                      className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(prospect.id)}
                          aria-label={`Select ${prospect.fullName}`}
                          className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-medium text-slate-900 truncate">
                            <span className="truncate">{prospect.fullName}</span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className={`text-xs font-medium ${st.tone}`}>{st.text}</span>
                          </div>
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {prospect.headline || `/in/${prospect.publicId}`}
                            {prospect.lastError && (
                              <span className="text-rose-700"> · {prospect.lastError}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSingleConnect(prospect)}
                          disabled={isBusy || batchRunner.running}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <UserPlus className="w-3 h-3" />
                          )}
                          Connect
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSingleMessage(prospect)}
                          disabled={isBusy || batchRunner.running}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <MessageSquare className="w-3 h-3" />
                          Message
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Execution Activity */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Voyager API Activity</h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {activities.length} events
              </span>
            </div>
            {activities.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                API requests, profile URN lookups, connection invites, and messages will log here.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 max-h-64 overflow-y-auto">
                {activities.slice(0, 25).map((act) => (
                  <div
                    key={act.id}
                    className="px-6 py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-medium ${
                            act.ok ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {act.ok ? "OK" : "ERR"}
                        </span>
                        <span className="text-slate-800 truncate">{act.summary}</span>
                      </div>
                      {act.endpoint && (
                        <div className="font-mono text-[11px] text-slate-400 truncate mt-0.5">
                          {act.endpoint}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                      {act.statusCode ? `${act.statusCode} · ` : ""}
                      {act.latencyMs !== undefined ? `${act.latencyMs}ms · ` : ""}
                      {new Date(act.at).toLocaleTimeString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
