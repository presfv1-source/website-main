"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@clerk/nextjs";

export default function SeedPage() {
  const router = useRouter();
  const { isLoaded, user } = useUser();

  useEffect(() => {
    if (!isLoaded) return;
    const meta = user?.publicMetadata as { platform_role?: string; role?: string } | undefined;
    const isSuper = meta?.platform_role === "super_admin" || meta?.role === "super_admin";
    if (!isSuper) {
      router.replace("/");
    }
  }, [isLoaded, user, router]);

  return <SeedPageInner />;
}

function SeedPageInner() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSeed() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/seed", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to seed");
      setResult(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleClear() {
    if (!confirm("This will delete all test data. Are you sure?")) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/seed", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to clear");
      setResult(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
      <div className="bg-white rounded-2xl shadow-lg p-8 max-w-lg w-full">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Test Data Seeder</h1>
        <p className="text-gray-500 text-sm mb-6">
          Create a sample brokerage with agents, leads, and conversations to test the app.
          You must be signed in first — your account will be linked as the brokerage owner.
        </p>

        <div className="flex gap-3 mb-6">
          <button
            onClick={handleSeed}
            disabled={loading}
            className="flex-1 bg-black text-white rounded-xl px-5 py-3 font-medium text-sm hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {loading ? "Working..." : "Create Test Data"}
          </button>
          <button
            onClick={handleClear}
            disabled={loading}
            className="flex-1 border border-gray-200 text-gray-700 rounded-xl px-5 py-3 font-medium text-sm hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            Clear Test Data
          </button>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm mb-4">
            {error}
          </div>
        )}

        {result && (
          <div className="bg-green-50 border border-green-200 text-green-700 rounded-xl p-4 text-sm">
            <p className="font-medium mb-2">{result.message}</p>
            {result.data && (
              <pre className="text-xs bg-green-100 rounded-lg p-3 overflow-auto">
                {JSON.stringify(result.data, null, 2)}
              </pre>
            )}
            {result.success && (
              <a
                href="/app/dashboard"
                className="inline-block mt-3 text-green-800 underline font-medium"
              >
                Go to Dashboard &rarr;
              </a>
            )}
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-gray-100">
          <h2 className="text-sm font-semibold text-gray-700 mb-2">What gets created:</h2>
          <ul className="text-xs text-gray-500 space-y-1">
            <li>• 1 brokerage ("Texas Premier Realty")</li>
            <li>• Your account linked as Owner + Platform Admin</li>
            <li>• 3 sample agents (Maria, Jake, Priya)</li>
            <li>• 50 leads with varied statuses spread over 14 days</li>
            <li>• Realistic SMS conversation threads for each lead</li>
            <li>• 2 routing rules</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
