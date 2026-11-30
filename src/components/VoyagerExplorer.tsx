import React, { useState } from "react";
import { Check, Copy, Download, Loader2, Play } from "lucide-react";
import type {
  ApiAnythingDiagnostics,
  LinkedInOperationSpec,
  SessionStatus,
} from "../types.ts";

interface VoyagerExplorerProps {
  diagnostics: ApiAnythingDiagnostics;
  sessionStatus: SessionStatus;
  onOpenSessionModal: () => void;
}

export function VoyagerExplorer({
  diagnostics,
  sessionStatus,
  onOpenSessionModal,
}: VoyagerExplorerProps) {
  const ops = diagnostics.linkedinOperations;
  const [selectedName, setSelectedName] = useState<string>(ops[0]?.name || "getMe");
  const selectedOp: LinkedInOperationSpec | undefined =
    ops.find((o) => o.name === selectedName) || ops[0];

  const [paramValues, setParamValues] = useState<Record<string, string>>({
    publicId: "williamhgates",
    universalName: "microsoft",
    keywords: "SaaS founder",
  });

  const [running, setRunning] = useState(false);
  const [responseJson, setResponseJson] = useState<string | null>(null);
  const [copiedSpec, setCopiedSpec] = useState(false);

  async function handleRunOp() {
    if (!selectedOp) return;
    if (!selectedOp.readOnly) {
      setResponseJson(
        JSON.stringify(
          {
            note: "Write operations (sendConnectionRequest, sendMessage) are executed safely from the Outreach or Clients tabs to enforce template rendering, URN resolution, and daily quotas.",
          },
          null,
          2
        )
      );
      return;
    }
    if (!sessionStatus.connected) {
      onOpenSessionModal();
      return;
    }

    setRunning(true);
    setResponseJson(null);
    try {
      const args: Record<string, string> = {};
      for (const p of selectedOp.params) {
        if (paramValues[p.name]) {
          args[p.name] = paramValues[p.name];
        }
      }
      const res = await fetch("/api/api-anything/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site: "linkedin",
          op: selectedOp.name,
          args,
        }),
      });
      const data = await res.json();
      setResponseJson(JSON.stringify(data.result || data, null, 2));
    } catch {
      setResponseJson(JSON.stringify({ error: "Failed to run operation." }, null, 2));
    } finally {
      setRunning(false);
    }
  }

  async function handleCopyExport() {
    try {
      const res = await fetch("/api/api-anything/export");
      const data = await res.json();
      await navigator.clipboard.writeText(JSON.stringify(data.spec || data, null, 2));
      setCopiedSpec(true);
      setTimeout(() => setCopiedSpec(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleDownloadExport() {
    const res = await fetch("/api/api-anything/export");
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data.spec || data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "linkedin.api-anything.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Reverse-Engineered LinkedIn Voyager API
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {ops.length} operations loaded from api-anything ({diagnostics.linkedinSpecSource} spec) · Uses li_at session cookie &amp; JSESSIONID csrf-token
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyExport}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedSpec ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSpec ? "Copied Spec" : "Copy Sanitized Spec"}
          </button>
          <button
            type="button"
            onClick={handleDownloadExport}
            className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export linkedin.json
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Operation Selector */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {ops.map((op) => {
            const active = selectedOp?.name === op.name;
            return (
              <button
                key={op.name}
                type="button"
                onClick={() => {
                  setSelectedName(op.name);
                  setResponseJson(null);
                }}
                className={`w-full text-left px-5 py-3.5 transition-colors ${
                  active ? "bg-blue-50/70" : "hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-900 font-mono">
                    {op.name}
                  </span>
                  <span
                    className={`text-[11px] font-mono font-semibold ${
                      op.method === "POST" ? "text-amber-700" : "text-blue-700"
                    }`}
                  >
                    {op.method}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">{op.description}</p>
              </button>
            );
          })}
        </div>

        {/* Right Endpoint Detail & Live Tester */}
        {selectedOp && (
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span
                    className={`font-mono text-xs font-semibold ${
                      selectedOp.method === "POST" ? "text-amber-700" : "text-blue-700"
                    }`}
                  >
                    {selectedOp.method}
                  </span>
                  <h3 className="text-base font-semibold text-slate-900 font-mono">
                    {selectedOp.name}
                  </h3>
                  <span className="text-xs text-slate-400">·</span>
                  <span className="text-xs text-slate-600">
                    {selectedOp.readOnly ? "Read operation" : "Write operation"}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5">{selectedOp.description}</p>
              </div>

              {selectedOp.readOnly && (
                <button
                  type="button"
                  onClick={handleRunOp}
                  disabled={running}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {running ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  Execute Live Call
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-500">Endpoint URL Template</div>
              <div className="p-3 bg-slate-900 text-slate-100 rounded-lg font-mono text-xs break-all">
                {selectedOp.url}
              </div>
            </div>

            {selectedOp.params.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-800">Parameters</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {selectedOp.params.map((param) => (
                    <div key={param.name}>
                      <label className="block text-xs font-mono text-slate-700 mb-1">
                        {param.name}
                        {param.required ? " *" : ""}
                      </label>
                      <input
                        type="text"
                        value={paramValues[param.name] || ""}
                        onChange={(e) =>
                          setParamValues((prev) => ({
                            ...prev,
                            [param.name]: e.target.value,
                          }))
                        }
                        placeholder={param.description || param.name}
                        className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">Required Headers</div>
                <pre className="p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 overflow-x-auto">
                  {JSON.stringify(
                    {
                      ...selectedOp.headers,
                      "csrf-token": "<JSESSIONID strip-quotes>",
                      cookie: "li_at=<token>; JSESSIONID=<token>",
                    },
                    null,
                    2
                  )}
                </pre>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">
                  {selectedOp.bodyTemplate ? "JSON Request Body" : "Response Extraction"}
                </div>
                <pre className="p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 overflow-x-auto">
                  {selectedOp.bodyTemplate
                    ? JSON.stringify(JSON.parse(selectedOp.bodyTemplate), null, 2)
                    : JSON.stringify(
                        {
                          extract: selectedOp.responseExtract || "raw json",
                          pick: selectedOp.responsePick || [],
                        },
                        null,
                        2
                      )}
                </pre>
              </div>
            </div>

            {responseJson && (
              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-800">Live Response</div>
                <pre className="p-4 bg-slate-900 text-emerald-300 rounded-lg font-mono text-xs overflow-x-auto max-h-80">
                  {responseJson}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
