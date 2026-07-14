"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import { useUser } from "@/hooks/useUser";

export default function RoutingError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { isSuperAdmin } = useUser();

  useEffect(() => {
    console.error("[routing error boundary]", {
      name: error?.name,
      message: error?.message,
      digest: error?.digest,
      stack: error?.stack,
    });
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-4">
      <div className="flex items-center justify-center h-16 w-16 rounded-2xl bg-red-50 border border-red-100">
        <AlertTriangle className="h-7 w-7 text-red-500" />
      </div>
      <div className="text-center max-w-xl">
        <h1 className="text-xl font-semibold text-[#111]">Routing page failed to load</h1>
        <p className="mt-2 text-sm text-[#666] leading-relaxed">
          We hit an unexpected error rendering the routing page. Share the details below with support
          so we can pinpoint the cause.
        </p>
        <div className="mt-4 rounded-lg border border-[#e8e8e8] bg-[#fafafa] p-3 text-left text-xs font-mono text-[#444] break-all">
          {isSuperAdmin ? (
            <>
              <div><span className="text-[#888]">name:</span> {error?.name || "Error"}</div>
              <div><span className="text-[#888]">message:</span> {error?.message || "(no message)"}</div>
              {error?.digest && (
                <div><span className="text-[#888]">digest:</span> {error.digest}</div>
              )}
            </>
          ) : (
            <div>
              <span className="text-[#888]">Error ID:</span>{" "}
              {error?.digest || "unknown"}
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-3">
        <button
          onClick={reset}
          className="flex items-center gap-2 rounded-xl border border-[#e8e8e8] bg-white px-4 py-2 text-sm font-medium text-[#333] hover:bg-gray-50 transition shadow-sm"
        >
          <RefreshCw className="h-4 w-4" />
          Try Again
        </button>
        <Link
          href="/app/dashboard"
          className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition shadow-sm"
        >
          <Home className="h-4 w-4" />
          Dashboard
        </Link>
      </div>
    </div>
  );
}
