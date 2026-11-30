import React, { useState } from "react";
import { Check, CheckCircle2, Copy, Loader2, Terminal } from "lucide-react";
import type { ApiAnythingDiagnostics } from "../types.ts";

interface ApiAnythingSetupProps {
  diagnostics: ApiAnythingDiagnostics;
  onRefresh: () => Promise<void>;
}

const AGENTS = [
  { id: "claude-code", label: "Claude Code" },
  { id: "cursor", label: "Cursor" },
  { id: "codex", label: "Codex" },
  { id: "claude-desktop", label: "Claude Desktop" },
  { id: "gemini", label: "Gemini CLI" },
  { id: "vscode", label: "VS Code" },
] as const;

export function ApiAnythingSetup({ diagnostics, onRefresh }: ApiAnythingSetupProps) {
  const [selectedAgent, setSelectedAgent] = useState<string>("claude-code");
  const [catalogMode, setCatalogMode] = useState<"no-share" | "local-only" | "yes">("no-share");
  const [testingHn, setTestingHn] = useState(false);
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const setupCommand =
    catalogMode === "yes"
      ? `npx -y api-anything setup --agents ${selectedAgent} --yes`
      : catalogMode === "local-only"
      ? `npx -y api-anything setup --agents ${selectedAgent} --no-share --local-only`
      : `npx -y api-anything setup --agents ${selectedAgent} --no-share`;

  async function handleRunBaselineTest() {
    setTestingHn(true);
    setTestOutput(null);
    try {
      const res = await fetch("/api/api-anything/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site: "hacker-news",
          op: "search",
          args: { query: "sqlite" },
        }),
      });
      const data = await res.json();
      setTestOutput(JSON.stringify(data.result || data, null, 2));
      await onRefresh();
    } catch {
      setTestOutput(JSON.stringify({ error: "Baseline call failed." }, null, 2));
    } finally {
      setTestingHn(false);
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-6">
      {/* Runtime Status Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">Node.js Runtime</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums flex items-center gap-2">
            <span>{diagnostics.nodeVersion}</span>
            {diagnostics.nodeSupported && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">API-Anything SDK</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
            {diagnostics.apiAnythingVersion}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">Available Sites</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
            {diagnostics.bundledSitesCount}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-slate-500">LinkedIn Spec Source</div>
          <div className="mt-1 text-lg font-semibold text-slate-900 font-mono">
            {diagnostics.linkedinSpecSource}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Verification & INSTALL.md Checklist */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Installed Backend Verification
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                api-anything is installed in this server environment at {diagnostics.homeDir}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunBaselineTest}
              disabled={testingHn}
              className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {testingHn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Terminal className="w-3.5 h-3.5" />
              )}
              Run Step 4 Test Call
            </button>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {diagnostics.installSteps.map((step, index) => (
              <div key={step.id} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                  <span>
                    0{index + 1}. {step.title}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{step.description}</p>
                <div className="font-mono text-[11px] bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-slate-800 break-all">
                  {step.command}
                </div>
              </div>
            ))}
          </div>

          {testOutput && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-800">
                Live Tier-1 Call Output (hacker-news search query=sqlite)
              </div>
              <pre className="p-4 bg-slate-900 text-emerald-300 rounded-lg font-mono text-xs overflow-x-auto max-h-64">
                {testOutput}
              </pre>
            </div>
          )}
        </div>

        {/* Right: Local Machine MCP Configurator + Call Log */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Local Desktop Agent Setup (INSTALL.md)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                To also connect api-anything MCP to an AI coding agent on your own computer, select your client and catalog preference:
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg">
              {AGENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelectedAgent(a.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedAgent === a.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="catalogMode"
                  checked={catalogMode === "no-share"}
                  onChange={() => setCatalogMode("no-share")}
                />
                <span>Private (--no-share)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="catalogMode"
                  checked={catalogMode === "local-only"}
                  onChange={() => setCatalogMode("local-only")}
                />
                <span>Strict offline (--no-share --local-only)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="catalogMode"
                  checked={catalogMode === "yes"}
                  onChange={() => setCatalogMode("yes")}
                />
                <span>Shared catalog (--yes)</span>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 p-3 bg-slate-900 text-slate-100 rounded-lg">
              <code className="font-mono text-xs break-all">{setupCommand}</code>
              <button
                type="button"
                onClick={() => handleCopy(setupCommand)}
                className="p-1.5 text-slate-300 hover:text-white rounded shrink-0"
                aria-label="Copy setup command"
              >
                {copiedCmd ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>

            <details className="text-xs">
              <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900">
                View raw mcp --print-config output
              </summary>
              <pre className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 overflow-x-auto max-h-56">
                {diagnostics.mcpPrintConfig}
              </pre>
            </details>
          </div>

          {/* api-anything Call Ledger */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                api-anything Ledger (calls.jsonl)
              </h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {diagnostics.recentCalls.length} recorded
              </span>
            </div>
            {diagnostics.recentCalls.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No api-anything calls recorded yet. Run the Step 4 test call above to verify.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 max-h-60 overflow-y-auto">
                {diagnostics.recentCalls.map((c, idx) => (
                  <div
                    key={`${c.at || idx}-${c.op}`}
                    className="px-6 py-2.5 flex items-center justify-between text-xs"
                  >
                    <div className="font-mono text-slate-800">
                      {c.site}.{c.op}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {c.class} · tier {c.tier ?? 1} · {c.ms}ms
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
