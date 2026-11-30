import React, { useState } from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import type {
  LinkedInSearchPerson,
  Prospect,
  ProspectStatus,
  SessionStatus,
} from "../types.ts";

interface ClientsWorkspaceProps {
  prospects: Prospect[];
  sessionStatus: SessionStatus;
  defaultNoteTemplate: string;
  defaultMessageTemplate: string;
  onRefresh: () => Promise<void>;
  onOpenSessionModal: () => void;
}

const STATUS_FILTERS: Array<{ key: "all" | ProspectStatus; label: string }> = [
  { key: "all", label: "All" },
  { key: "discovered", label: "Discovered" },
  { key: "connect_sent", label: "Invite Sent" },
  { key: "connected", label: "Connected" },
  { key: "messaged", label: "Messaged" },
  { key: "failed", label: "Failed" },
];

export function ClientsWorkspace({
  prospects,
  sessionStatus,
  defaultNoteTemplate,
  defaultMessageTemplate,
  onRefresh,
  onOpenSessionModal,
}: ClientsWorkspaceProps) {
  const [keywords, setKeywords] = useState("SaaS founder CEO");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<LinkedInSearchPerson[]>([]);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  const [showImportPanel, setShowImportPanel] = useState(false);
  const [rawUrls, setRawUrls] = useState("");
  const [importing, setImporting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<"all" | ProspectStatus>("all");
  const [tableFilter, setTableFilter] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [drawerProspectId, setDrawerProspectId] = useState<string | null>(null);

  const [drawerNote, setDrawerNote] = useState(defaultNoteTemplate);
  const [drawerMsg, setDrawerMsg] = useState(defaultMessageTemplate);
  const [drawerStatusMsg, setDrawerStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const drawerProspect = prospects.find((p) => p.id === drawerProspectId) || null;

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    setSearching(true);
    setSearchMessage(null);
    try {
      const res = await fetch("/api/linkedin/search-people", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSearchResults([]);
        setSearchMessage(
          data.reason || data.error || "LinkedIn search did not return results."
        );
        return;
      }
      setSearchResults(data.people || []);
      setSearchMessage(
        `Fetched ${(data.people || []).length} profiles via api-anything searchPeople (${data.ms}ms).`
      );
    } catch {
      setSearchMessage("Request failed while querying LinkedIn Voyager search.");
    } finally {
      setSearching(false);
    }
  }

  async function handleAddSearchResults(items: LinkedInSearchPerson[]) {
    if (items.length === 0) return;
    setImporting(true);
    try {
      const res = await fetch("/api/prospects/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prospects: items }),
      });
      if (res.ok) {
        const data = await res.json();
        await onRefresh();
        setSearchMessage(
          `Added ${data.addedCount} new clients (${data.updatedCount} updated) to your pipeline.`
        );
      }
    } finally {
      setImporting(false);
    }
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    setImporting(true);
    try {
      const res = await fetch("/api/prospects/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawUrls }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSearchMessage(data.error || "Could not parse LinkedIn URLs.");
        return;
      }
      setRawUrls("");
      setShowImportPanel(false);
      await onRefresh();
      setSearchMessage(`Imported ${data.addedCount} clients into your pipeline.`);
    } finally {
      setImporting(false);
    }
  }

  async function handleEnrich(prospectId: string) {
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    setBusyId(prospectId);
    setDrawerStatusMsg(null);
    try {
      const res = await fetch(`/api/prospects/${encodeURIComponent(prospectId)}/enrich`, {
        method: "POST",
      });
      const data = await res.json();
      await onRefresh();
      setDrawerStatusMsg({
        ok: Boolean(data.ok),
        text: data.ok
          ? `Resolved URN ${data.prospect?.entityUrn || data.prospect?.memberId}`
          : data.error || "Failed to enrich profile.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(prospectId: string) {
    setBusyId(prospectId);
    try {
      await fetch(`/api/prospects/${encodeURIComponent(prospectId)}`, {
        method: "DELETE",
      });
      if (drawerProspectId === prospectId) setDrawerProspectId(null);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatusOverride(prospectId: string, status: ProspectStatus) {
    await fetch(`/api/prospects/${encodeURIComponent(prospectId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await onRefresh();
  }

  async function handleDrawerConnect() {
    if (!drawerProspect) return;
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    setBusyId(drawerProspect.id);
    setDrawerStatusMsg(null);
    try {
      const res = await fetch("/api/outreach/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId: drawerProspect.id,
          customNote: drawerNote,
          sendNote: drawerNote.trim().length > 0,
        }),
      });
      const data = await res.json();
      await onRefresh();
      setDrawerStatusMsg({
        ok: Boolean(data.ok),
        text: data.ok
          ? "Connection request sent via Voyager verifyQuotaAndCreateV2."
          : data.error || "Connection request failed.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDrawerMessage() {
    if (!drawerProspect) return;
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }
    setBusyId(drawerProspect.id);
    setDrawerStatusMsg(null);
    try {
      const res = await fetch("/api/outreach/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId: drawerProspect.id,
          message: drawerMsg,
        }),
      });
      const data = await res.json();
      await onRefresh();
      setDrawerStatusMsg({
        ok: Boolean(data.ok),
        text: data.ok
          ? "Message delivered via Voyager messaging/conversations."
          : data.error || "Message failed.",
      });
    } finally {
      setBusyId(null);
    }
  }

  const filteredProspects = prospects.filter((p) => {
    if (statusFilter !== "all" && p.status !== statusFilter) return false;
    if (!tableFilter.trim()) return true;
    const q = tableFilter.toLowerCase();
    return (
      p.fullName.toLowerCase().includes(q) ||
      p.headline.toLowerCase().includes(q) ||
      p.company.toLowerCase().includes(q) ||
      p.publicId.toLowerCase().includes(q)
    );
  });

  const existingIds = new Set(prospects.map((p) => p.publicId.toLowerCase()));

  return (
    <div className="space-y-6">
      {/* LinkedIn Client Grabber (Search + Import) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Grab Clients from LinkedIn
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Queries LinkedIn Voyager People Search via api-anything or imports profile URLs directly
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowImportPanel((v) => !v)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {showImportPanel ? "Hide URL Import" : "Paste Profile URLs / CSV"}
          </button>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="e.g. SaaS founder London or VP Marketing fintech (words and spaces only)"
              className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            Search LinkedIn
          </button>
        </form>

        {searchMessage && (
          <p className="text-xs text-slate-600">{searchMessage}</p>
        )}

        {showImportPanel && (
          <form
            onSubmit={handleBulkImport}
            className="pt-4 border-t border-slate-200 space-y-3"
          >
            <label
              htmlFor="bulk-urls-input"
              className="block text-xs font-medium text-slate-700"
            >
              Paste LinkedIn profile URLs or CSV lines (one per line: url, name, headline, company, location)
            </label>
            <textarea
              id="bulk-urls-input"
              rows={4}
              value={rawUrls}
              onChange={(e) => setRawUrls(e.target.value)}
              placeholder={`https://www.linkedin.com/in/williamhgates/\nhttps://www.linkedin.com/in/satyanadella/, Satya Nadella, Chairman and CEO at Microsoft, Microsoft`}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importing || !rawUrls.trim()}
                className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40"
              >
                {importing ? "Importing..." : "Import Clients"}
              </button>
            </div>
          </form>
        )}

        {searchResults.length > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Search Results ({searchResults.length})
              </span>
              <button
                type="button"
                onClick={() => handleAddSearchResults(searchResults)}
                disabled={importing}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Add All to Pipeline
              </button>
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {searchResults.map((person) => {
                const added = existingIds.has(person.publicId.toLowerCase());
                return (
                  <div
                    key={person.publicId}
                    className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 flex items-center gap-2">
                        <span>{person.name}</span>
                        {person.distance && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-500 font-normal">{person.distance}</span>
                          </>
                        )}
                        {person.location && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-500 font-normal truncate">{person.location}</span>
                          </>
                        )}
                      </div>
                      <div className="text-slate-500 truncate mt-0.5">{person.headline}</div>
                    </div>
                    <button
                      type="button"
                      disabled={added || importing}
                      onClick={() => handleAddSearchResults([person])}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1 shrink-0"
                    >
                      {added ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          Added
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          Add
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Pipeline Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {STATUS_FILTERS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.key
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder="Filter clients..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
        </div>

        {filteredProspects.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {prospects.length === 0
              ? "No clients saved yet. Search LinkedIn above or paste profile URLs to begin."
              : "No clients match the current filter."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-6">Client</th>
                  <th className="py-2.5 px-4">Role &amp; Company</th>
                  <th className="py-2.5 px-4">Voyager URN</th>
                  <th className="py-2.5 px-4">Stage</th>
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredProspects.map((p) => {
                  const isBusy = busyId === p.id;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900">{p.fullName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          /in/{p.publicId}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="text-slate-800 truncate">{p.headline || "—"}</div>
                        <div className="text-slate-500 truncate">
                          {p.company}
                          {p.location ? ` · ${p.location}` : ""}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        {p.memberId ? (
                          <span className="text-emerald-700">{p.memberId.slice(0, 14)}…</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleEnrich(p.id)}
                            disabled={isBusy}
                            className="text-blue-700 hover:underline inline-flex items-center gap-1"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Sparkles className="w-3 h-3" />
                            )}
                            Resolve URN
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Stage for ${p.fullName}`}
                          value={p.status}
                          onChange={(e) =>
                            handleStatusOverride(p.id, e.target.value as ProspectStatus)
                          }
                          className="text-xs bg-transparent border border-slate-200 rounded px-2 py-1 text-slate-700 focus:outline-none focus:border-blue-600"
                        >
                          <option value="discovered">Discovered</option>
                          <option value="queued">Queued</option>
                          <option value="connect_sent">Invite Sent</option>
                          <option value="connected">Connected</option>
                          <option value="messaged">Messaged</option>
                          <option value="replied">Replied</option>
                          <option value="failed">Failed</option>
                        </select>
                      </td>
                      <td className="py-3 px-6 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDrawerProspectId(p.id);
                              setDrawerNote(defaultNoteTemplate);
                              setDrawerMsg(defaultMessageTemplate);
                              setDrawerStatusMsg(null);
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 whitespace-nowrap"
                          >
                            Outreach Thread
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p.id)}
                            disabled={isBusy}
                            aria-label={`Remove ${p.fullName}`}
                            className="p-1.5 text-slate-400 hover:text-rose-700 rounded hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Prospect Outreach Drawer */}
      {drawerProspect && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  {drawerProspect.fullName}
                </h3>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {drawerProspect.headline || `/in/${drawerProspect.publicId}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerProspectId(null)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                aria-label="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-800">Profile Metadata</span>
                  <a
                    href={drawerProspect.profileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-700 hover:underline inline-flex items-center gap-1"
                  >
                    LinkedIn
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div>Company: {drawerProspect.company || "—"}</div>
                <div>Location: {drawerProspect.location || "—"}</div>
                <div className="font-mono text-[11px] break-all">
                  URN: {drawerProspect.entityUrn || "Not resolved yet"}
                </div>
                {!drawerProspect.entityUrn && (
                  <button
                    type="button"
                    onClick={() => handleEnrich(drawerProspect.id)}
                    disabled={busyId === drawerProspect.id}
                    className="mt-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Fetch Full Profile &amp; URN
                  </button>
                )}
              </div>

              {drawerStatusMsg && (
                <div
                  className={`p-3 rounded-lg text-xs border ${
                    drawerStatusMsg.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-rose-50 border-rose-200 text-rose-800"
                  }`}
                >
                  {drawerStatusMsg.text}
                </div>
              )}

              {/* Connection Request Box */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-slate-800">
                  Send Connection Request
                </label>
                <textarea
                  rows={3}
                  value={drawerNote}
                  onChange={(e) => setDrawerNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleDrawerConnect}
                  disabled={busyId === drawerProspect.id}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Send Invite Now
                </button>
              </div>

              {/* Direct Message Box */}
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-800">
                  Send Direct Message
                </label>
                <textarea
                  rows={4}
                  value={drawerMsg}
                  onChange={(e) => setDrawerMsg(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleDrawerMessage}
                  disabled={busyId === drawerProspect.id}
                  className="px-4 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Send Message Now
                </button>
              </div>

              {/* Sent History */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h4 className="text-xs font-semibold text-slate-800">
                  Outreach Log ({drawerProspect.messages.length})
                </h4>
                {drawerProspect.messages.length === 0 ? (
                  <p className="text-xs text-slate-500">No messages sent to this client yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {drawerProspect.messages.map((m) => (
                      <div
                        key={m.id}
                        className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-medium text-slate-700">
                            {m.kind === "connection_note" ? "Connection Note" : "Direct Message"}
                          </span>
                          <span className="font-mono tabular-nums">
                            {new Date(m.sentAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-slate-800 whitespace-pre-wrap">{m.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
