"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Counts = Record<string, number>;

export function DemoResetClient({ currentName }: { currentName: string }) {
  const [newName, setNewName] = useState(currentName);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleReset() {
    setError(null);
    setResult(null);
    const confirmed = window.confirm(
      "This permanently deletes ALL leads, messages, tasks and every non-owner team member in this account. This cannot be undone. Continue?"
    );
    if (!confirmed) return;

    setBusy(true);
    try {
      const res = await fetch("/api/owner/demo-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: "RESET",
          ...(newName.trim() ? { newName: newName.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json?.error?.message ?? "Reset failed");
      } else {
        setResult(json.data.counts as Counts);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl p-6">
      <Card>
        <CardHeader>
          <CardTitle>Reset account for demo</CardTitle>
          <CardDescription>
            Permanently removes all leads, conversations, tasks and every
            non-owner team member from this account. Your owner login and your
            phone number are kept. Use this to start from a clean slate before a
            demo.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="newName">Brokerage name</Label>
            <Input
              id="newName"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Your brokerage name"
            />
          </div>

          <Button
            variant="destructive"
            disabled={busy}
            onClick={handleReset}
            className="w-full"
          >
            {busy ? "Resetting…" : "Reset account for demo"}
          </Button>

          {error && (
            <p className="text-sm text-red-600">Error: {error}</p>
          )}

          {result && (
            <div className="rounded-md border border-green-200 bg-green-50 p-4 text-sm text-green-800">
              <p className="font-medium">Done — your account is clean.</p>
              <ul className="mt-2 list-disc pl-5">
                <li>{result.leads ?? 0} leads removed</li>
                <li>{result.messages ?? 0} messages removed</li>
                <li>{result.removedUsers ?? 0} team members deleted</li>
                <li>{result.detachedSuperAdmin ?? 0} admin account detached</li>
              </ul>
              <p className="mt-2">Refresh your dashboard to see the changes.</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
