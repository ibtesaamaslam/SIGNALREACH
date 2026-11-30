import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ApiAnythingSetup } from "./components/ApiAnythingSetup.tsx";
import { ClientsWorkspace } from "./components/ClientsWorkspace.tsx";
import { OutreachWorkspace } from "./components/OutreachWorkspace.tsx";
import { SessionModal } from "./components/SessionModal.tsx";
import { VoyagerExplorer } from "./components/VoyagerExplorer.tsx";
import type { BootstrapPayload, SessionStatus } from "./types.ts";

type ActiveTab = "outreach" | "clients" | "voyager" | "api-anything";

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("outreach");
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [verifiedProfile, setVerifiedProfile] = useState<Record<string, unknown> | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/bootstrap");
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }
      const payload = (await res.json()) as BootstrapPayload;
      setData(payload);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!data?.batchRunner.running) return;
    const timer = setInterval(() => {
      void (async () => {
        try {
          const res = await fetch("/api/outreach/batch-status");
          if (!res.ok) return;
          const statusPayload = await res.json();
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  batchRunner: statusPayload.batchRunner,
                  store: statusPayload.store,
                }
              : prev
          );
        } catch {
          // ignore transient poll error
        }
      })();
    }, 1500);
    return () => clearInterval(timer);
  }, [data?.batchRunner.running]);

  function handleSessionUpdated(
    nextStatus: SessionStatus,
    me: Record<string, unknown> | null
  ) {
    setVerifiedProfile(me);
    setData((prev) => (prev ? { ...prev, sessionStatus: nextStatus } : prev));
    void loadBootstrap();
  }

  const navItems: Array<{ key: ActiveTab; label: string }> = [
    { key: "outreach", label: "Outreach" },
    { key: "clients", label: "Clients" },
    { key: "voyager", label: "LinkedIn API" },
    { key: "api-anything", label: "API-Anything" },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab("outreach")}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            SignalReach
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "border-blue-700 text-slate-900"
                      : "border-transparent text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setSessionModalOpen(true)}
              className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                data?.sessionStatus.connected
                  ? "bg-slate-900 text-white hover:bg-slate-800"
                  : "bg-blue-700 text-white hover:bg-blue-800"
              }`}
            >
              {data?.sessionStatus.connected ? "Session Connected" : "Connect LinkedIn"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 flex items-center justify-center gap-3 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Initializing api-anything &amp; LinkedIn Voyager workspace...</span>
          </div>
        ) : loadError || !data ? (
          <div className="bg-white border border-rose-200 rounded-xl p-8 space-y-3">
            <h1 className="text-base font-semibold text-rose-800">
              Unable to load workspace
            </h1>
            <p className="text-xs text-rose-700">{loadError || "Unknown server error."}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadBootstrap();
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {activeTab === "outreach" && (
              <OutreachWorkspace
                prospects={data.store.prospects}
                campaign={data.store.campaigns[0]}
                activities={data.store.activities}
                sessionStatus={data.sessionStatus}
                batchRunner={data.batchRunner}
                onRefresh={loadBootstrap}
                onOpenSessionModal={() => setSessionModalOpen(true)}
                onOpenClientsTab={() => setActiveTab("clients")}
              />
            )}

            {activeTab === "clients" && (
              <ClientsWorkspace
                prospects={data.store.prospects}
                sessionStatus={data.sessionStatus}
                defaultNoteTemplate={data.store.campaigns[0]?.connectionNoteTemplate || ""}
                defaultMessageTemplate={data.store.campaigns[0]?.followUpMessageTemplate || ""}
                onRefresh={loadBootstrap}
                onOpenSessionModal={() => setSessionModalOpen(true)}
              />
            )}

            {activeTab === "voyager" && (
              <VoyagerExplorer
                diagnostics={data.diagnostics}
                sessionStatus={data.sessionStatus}
                onOpenSessionModal={() => setSessionModalOpen(true)}
              />
            )}

            {activeTab === "api-anything" && (
              <ApiAnythingSetup
                diagnostics={data.diagnostics}
                onRefresh={loadBootstrap}
              />
            )}
          </>
        )}
      </main>

      {data && (
        <SessionModal
          open={sessionModalOpen}
          sessionStatus={data.sessionStatus}
          verifiedProfile={verifiedProfile}
          onClose={() => setSessionModalOpen(false)}
          onSessionUpdated={handleSessionUpdated}
        />
      )}
    </div>
  );
}
