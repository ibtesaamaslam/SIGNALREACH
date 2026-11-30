import React, { useState } from "react";
import { CheckCircle2, KeyRound, Loader2, ShieldAlert, Trash2, X } from "lucide-react";
import type { SessionStatus } from "../types.ts";

interface SessionModalProps {
  open: boolean;
  sessionStatus: SessionStatus;
  verifiedProfile: Record<string, unknown> | null;
  onClose: () => void;
  onSessionUpdated: (
    nextStatus: SessionStatus,
    me: Record<string, unknown> | null
  ) => void;
}

export function SessionModal({
  open,
  sessionStatus,
  verifiedProfile,
  onClose,
  onSessionUpdated,
}: SessionModalProps) {
  const [liAt, setLiAt] = useState("");
  const [jsessionId, setJsessionId] = useState("");
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  if (!open) return null;

  async function handleSaveCookies(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/session/cookies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liAt, jsessionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to save session cookies." });
        return;
      }
      onSessionUpdated(data.sessionStatus, data.me || null);
      if (data.verified) {
        setLiAt("");
        setJsessionId("");
        setFeedback({
          type: "success",
          text: `Session verified via Voyager /me for ${String(data.me?.firstName || "")} ${String(data.me?.lastName || "")}.`,
        });
      } else {
        setFeedback({
          type: "info",
          text: data.reason || "Cookies stored, but LinkedIn did not verify an active session.",
        });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error while saving session cookies." });
    } finally {
      setSaving(false);
    }
  }

  async function handleVerifyExisting() {
    setVerifying(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/session/verify", { method: "POST" });
      const data = await res.json();
      onSessionUpdated(data.sessionStatus, data.me || null);
      if (data.ok) {
        setFeedback({
          type: "success",
          text: `Verified active session (${data.ms}ms) as ${String(data.me?.firstName || "")} ${String(data.me?.lastName || "")}.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: data.reason || "Session could not be verified. Re-paste fresh cookies.",
        });
      }
    } catch {
      setFeedback({ type: "error", text: "Failed to verify session." });
    } finally {
      setVerifying(false);
    }
  }

  async function handleDisconnect() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/session/disconnect", { method: "POST" });
      const data = await res.json();
      onSessionUpdated(data.sessionStatus, null);
      setFeedback({ type: "info", text: "LinkedIn session cookies removed from server store." });
    } catch {
      setFeedback({ type: "error", text: "Failed to clear session." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-modal-title"
    >
      <div className="w-full max-w-xl border border-slate-200 bg-white rounded-xl shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="session-modal-title" className="text-base font-semibold text-slate-900">
              LinkedIn Voyager Session Connector
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cookies are saved server-side in api-anything (~/.api-anything/sessions/linkedin.json) and never exposed to client storage.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Close session modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {sessionStatus.connected && (
            <div className="flex items-center justify-between gap-4 p-4 border border-slate-200 rounded-lg bg-slate-50">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-medium text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Session cookies stored on server</span>
                </div>
                {verifiedProfile ? (
                  <p className="text-xs text-slate-600 mt-1 truncate">
                    Signed in as{" "}
                    <span className="font-medium text-slate-900">
                      {String(verifiedProfile.firstName || "")}{" "}
                      {String(verifiedProfile.lastName || "")}
                    </span>{" "}
                    · {String(verifiedProfile.occupation || verifiedProfile.publicIdentifier || "")}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 mt-1">
                    li_at &amp; JSESSIONID present · Click Verify to confirm against /voyager/api/me
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleVerifyExisting}
                  disabled={verifying || saving}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  {verifying ? "Checking..." : "Verify"}
                </button>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={saving}
                  className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-md hover:bg-rose-50 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            </div>
          )}

          <div className="text-xs text-slate-600 space-y-1.5 bg-slate-50 border border-slate-200 rounded-lg p-4">
            <p className="font-medium text-slate-800">How to grab your session cookies:</p>
            <ol className="list-decimal list-inside space-y-1">
              <li>Open LinkedIn in Chrome and sign in to your account.</li>
              <li>Open DevTools → Application → Cookies → https://www.linkedin.com.</li>
              <li>
                Copy <code className="font-mono text-slate-900">li_at</code> and{" "}
                <code className="font-mono text-slate-900">JSESSIONID</code> (used as{" "}
                <code className="font-mono text-slate-900">csrf-token</code>).
              </li>
            </ol>
          </div>

          <form onSubmit={handleSaveCookies} className="space-y-4">
            <div>
              <label
                htmlFor="li-at-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                li_at cookie value
              </label>
              <input
                id="li-at-input"
                type="password"
                value={liAt}
                onChange={(e) => setLiAt(e.target.value)}
                placeholder="AQEDAT..."
                required
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="jsession-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                JSESSIONID cookie value
              </label>
              <input
                id="jsession-input"
                type="password"
                value={jsessionId}
                onChange={(e) => setJsessionId(e.target.value)}
                placeholder='ajax:1234567890123456789 (quotes optional)'
                required
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            {feedback && (
              <div
                className={`p-3 rounded-lg text-xs border flex items-start gap-2 ${
                  feedback.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : feedback.type === "error"
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                }`}
              >
                {feedback.type === "error" ? (
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <KeyRound className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save &amp; Verify Session
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
