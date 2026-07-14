"use client";

import { useEffect, useState } from "react";
import { X, Eye } from "lucide-react";
import { SESSION_REFRESH_EVENT } from "@/hooks/useUser";

export function ImpersonationBanner() {
  const [brokerageName, setBrokerageName] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/session", { credentials: "include" })
      .then((r) => r.json())
      .then((json) => {
        if (json?.data?.impersonatedBrokerageName) {
          setBrokerageName(json.data.impersonatedBrokerageName);
        }
      })
      .catch(() => {});
  }, []);

  if (!brokerageName) return null;

  const handleExit = async () => {
    await fetch("/api/owner/impersonate/exit", {
      method: "POST",
      credentials: "include",
    });
    setBrokerageName(null);
    window.dispatchEvent(new Event(SESSION_REFRESH_EVENT));
    window.location.href = "/app/owner/brokerages";
  };

  return (
    <div className="bg-gradient-to-r from-purple-600 to-blue-600 text-white px-4 py-2 flex items-center justify-between text-sm font-medium z-50 shrink-0">
      <div className="flex items-center gap-2">
        <Eye className="w-4 h-4" />
        <span>Viewing as <strong>{brokerageName}</strong></span>
      </div>
      <button
        onClick={handleExit}
        className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/20 hover transition-colors text-sm font-medium"
      >
        <X className="w-3.5 h-3.5" />
        Exit
      </button>
    </div>
  );
}
