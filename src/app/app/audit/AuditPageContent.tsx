"use client";

import { useState, useMemo, useCallback } from "react";
import type { Role } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/roles";
import { AUDIT_ROUTES } from "@/lib/auditRoutes";
import {
  runAuditChecks,
  runAuditChecksFiltered,
  CATEGORY_LABELS,
  type AuditCheckResult,
  type AuditCategory,
} from "@/lib/auditChecks";
import { ENTITLEMENT_LABELS, type EntitlementKey, getEntitlements } from "@/lib/entitlements";
import { useAudit } from "@/lib/auditContext";
import {
  Shield,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Trash2,
  Play,
  ChevronDown,
  ClipboardCopy,
  Check,
} from "lucide-react";

type Plan = "pro";

const PLANS: { value: Plan; label: string }[] = [
  { value: "pro", label: "Essentials" },
  { value: "pro", label: "Pro" },
];

const ROLES: { value: Role; label: string }[] = [
  { value: "agent", label: "Agent" },
  { value: "broker", label: "Broker" },
  { value: "owner", label: "Owner" },
];

function groupByCategory(results: AuditCheckResult[]): Record<AuditCategory, AuditCheckResult[]> {
  const groups: Record<string, AuditCheckResult[]> = {};
  for (const r of results) {
    const cat = r.check.category;
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(r);
  }
  return groups as Record<AuditCategory, AuditCheckResult[]>;
}

export function AuditPageContent() {
  const audit = useAudit();
  const [selectedPlan, setSelectedPlan] = useState<Plan>("pro");
  const [selectedRole, setSelectedRole] = useState<Role>("broker");
  const [hasRun, setHasRun] = useState(false);
  const [results, setResults] = useState<AuditCheckResult[]>([]);
  const [copied, setCopied] = useState(false);

  const entitlementMatrix = useMemo(() => {
    const allKeys = Object.keys(ENTITLEMENT_LABELS) as EntitlementKey[];
    const essEnt = getEntitlements("broker");
    const proEnt = getEntitlements("broker");
    const agentEnt = getEntitlements("agent");
    const ownerEnt = getEntitlements("owner");
    return allKeys.map((key) => ({
      key,
      label: ENTITLEMENT_LABELS[key],
      agent: agentEnt[key],
      essentials: essEnt[key],
      pro: proEnt[key],
      owner: ownerEnt[key],
    }));
  }, []);

  const [filterMode, setFilterMode] = useState<"all" | "filtered">("all");

  function handleRunChecks(mode: "all" | "filtered" = "all") {
    const checkResults = mode === "all"
      ? runAuditChecks(selectedPlan, selectedRole)
      : runAuditChecksFiltered(selectedPlan, selectedRole);
    setResults(checkResults);
    setHasRun(true);
    setFilterMode(mode);

    audit.setSimulatedPlan(selectedPlan);
    audit.setSimulatedRole(selectedRole);
    audit.setActive(true);
    audit.clearLogs();
  }

  const passCount = results.filter((r) => r.pass).length;
  const failCount = results.filter((r) => !r.pass).length;
  const failedResults = results.filter((r) => !r.pass);
  const grouped = useMemo(() => groupByCategory(results), [results]);

  const buildFixList = useCallback(() => {
    if (failedResults.length === 0) return "All checks passed.";
    const lines = [
      `# Audit Fix List — ${new Date().toLocaleDateString()}`,
      `# Simulated: plan=${selectedPlan}, role=${selectedRole}`,
      `# ${failedResults.length} issue(s) found\n`,
    ];
    failedResults.forEach((r, i) => {
      const filePaths = r.check.fixHint.match(/src\/[^\s;—]+/g) ?? [];
      lines.push(`## ${i + 1}. ${r.check.label}`);
      lines.push(`- ID: ${r.check.id}`);
      lines.push(`- Category: ${CATEGORY_LABELS[r.check.category]}`);
      lines.push(`- Scenario: plan=${r.check.plan}, role=${ROLE_LABELS[r.check.role]}`);
      lines.push(`- Expected: ${r.expected ? "allowed" : "blocked"}`);
      lines.push(`- Actual: ${r.actual ? "allowed" : "blocked"}`);
      if (filePaths.length > 0) {
        lines.push(`- File(s): ${filePaths.join(", ")}`);
      }
      lines.push(`- Fix: ${r.check.fixHint}`);
      lines.push(`- Preview: /app/audit?audit=1&plan=${r.check.plan}&role=${r.check.role}`);
      lines.push("");
    });
    return lines.join("\n");
  }, [failedResults, selectedPlan, selectedRole]);

  function handleCopyFixList() {
    const text = buildFixList();
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-blue-100">
          <Shield className="h-6 w-6 text-blue-600" />
        </div>
        <div>
          <h1 className="text-2xl font-display font-bold text-[#111]">
            Audit Mode
          </h1>
          <p className="text-sm text-[#808090]">
            Scan for role/plan gating issues across the app
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6">
        <h2 className="text-sm font-semibold text-[#111] uppercase tracking-wider mb-4">
          Simulate
        </h2>
        <div className="flex flex-wrap gap-4 items-end">
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs font-medium text-[#808090] mb-1.5">Plan</label>
            <div className="relative">
              <select
                value={selectedPlan}
                onChange={(e) => setSelectedPlan(e.target.value as Plan)}
                className="w-full appearance-none rounded-xl border border-[#e2e2e2] bg-[#fafafa] text-[#111] px-4 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {PLANS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#808090] pointer-events-none" />
            </div>
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs font-medium text-[#808090] mb-1.5">Role</label>
            <div className="relative">
              <select
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value as Role)}
                className="w-full appearance-none rounded-xl border border-[#e2e2e2] bg-[#fafafa] text-[#111] px-4 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#808090] pointer-events-none" />
            </div>
          </div>
          <button
            onClick={() => handleRunChecks("all")}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm px-6 py-2.5 rounded-xl transition"
          >
            <Play className="h-4 w-4" />
            Run All Checks
          </button>
          <button
            onClick={() => handleRunChecks("filtered")}
            className="flex items-center gap-2 bg-[#111] hover:bg-[#222] text-white font-semibold text-sm px-6 py-2.5 rounded-xl transition"
          >
            <Play className="h-4 w-4" />
            Filter by Selection
          </button>
        </div>
      </div>

      {hasRun && (
        <>
          <div className="rounded-2xl border border-[#e8e8e8] bg-white overflow-hidden">
            <div className="px-6 py-4 border-b border-[#e8e8e8] flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-[#111] uppercase tracking-wider">
                Audit Report — {results.length} checks
              </h2>
              <div className="flex items-center gap-3 text-sm">
                <span className="flex items-center gap-1 text-green-600">
                  <CheckCircle2 className="h-4 w-4" />
                  {passCount} pass
                </span>
                <span className="flex items-center gap-1 text-red-500">
                  <XCircle className="h-4 w-4" />
                  {failCount} fail
                </span>
                {failCount > 0 && (
                  <button
                    onClick={handleCopyFixList}
                    className="flex items-center gap-1.5 ml-2 px-3 py-1.5 rounded-lg bg-red-100 text-red-700 text-xs font-semibold hover:bg-red-200 transition"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3" />
                        Copied
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3 w-3" />
                        Copy Fix List
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {(Object.entries(grouped) as [AuditCategory, AuditCheckResult[]][]).map(
              ([category, catResults]) => (
                <div key={category}>
                  <div className="px-6 py-2 bg-[#f8f8f8] border-b border-[#e8e8e8]">
                    <span className="text-xs font-semibold text-[#808090] uppercase tracking-wider">
                      {CATEGORY_LABELS[category]}
                    </span>
                    <span className="ml-2 text-xs text-[#b0b0b0]">
                      {catResults.filter((r) => r.pass).length}/{catResults.length} pass
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <tbody>
                        {catResults.map((r) => (
                          <tr
                            key={r.check.id}
                            className={`border-b border-[#f0f0f0] ${
                              !r.pass ? "bg-red-50/50" : ""
                            }`}
                          >
                            <td className="px-6 py-3 w-[40%]">
                              <div className="font-medium text-[#111]">
                                {r.check.label}
                              </div>
                              <div className="text-xs text-[#808090] mt-0.5">
                                {r.check.description}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-[#808090]">
                              <span className="inline-block px-2 py-0.5 rounded-md bg-[#f0f0f0] text-xs">
                                {r.check.plan}
                              </span>
                              <span className="inline-block px-2 py-0.5 rounded-md bg-[#f0f0f0] text-xs ml-1">
                                {ROLE_LABELS[r.check.role]}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <AccessBadge allowed={r.expected} />
                            </td>
                            <td className="px-4 py-3 text-center">
                              <AccessBadge allowed={r.actual} />
                            </td>
                            <td className="px-4 py-3 text-center">
                              {r.pass ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-100 text-green-700 text-xs font-semibold">
                                  <CheckCircle2 className="h-3 w-3" />
                                  PASS
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-100 text-red-700 text-xs font-semibold">
                                  <XCircle className="h-3 w-3" />
                                  FAIL
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-[#808090] max-w-[220px]">
                              {r.check.fixHint}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            )}
          </div>

          {failCount > 0 && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-red-800 uppercase tracking-wider">
                  Fix List ({failCount} issues)
                </h2>
                <button
                  onClick={handleCopyFixList}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-200 text-red-800 text-xs font-semibold hover:bg-red-300 transition"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3" />
                      Copied
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3 w-3" />
                      Copy to Clipboard
                    </>
                  )}
                </button>
              </div>
              <pre className="text-xs text-red-900 font-mono whitespace-pre-wrap bg-red-100 rounded-xl p-4 max-h-80 overflow-y-auto">
                {buildFixList()}
              </pre>
            </div>
          )}
        </>
      )}

      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6">
        <h2 className="text-sm font-semibold text-[#111] uppercase tracking-wider mb-4">
          Entitlement Matrix
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#e8e8e8]">
                <th className="text-left px-4 py-3 text-[#808090] font-medium">Feature</th>
                <th className="text-center px-4 py-3 text-[#808090] font-medium">Agent</th>
                <th className="text-center px-4 py-3 text-[#808090] font-medium">Essentials</th>
                <th className="text-center px-4 py-3 text-[#808090] font-medium">Pro</th>
                <th className="text-center px-4 py-3 text-[#808090] font-medium">Owner</th>
              </tr>
            </thead>
            <tbody>
              {entitlementMatrix.map((row) => (
                <tr key={row.key} className="border-b border-[#f0f0f0]">
                  <td className="px-4 py-2.5 text-[#111] font-medium">
                    {row.label}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <EntitlementDot allowed={row.agent} />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <EntitlementDot allowed={row.essentials} />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <EntitlementDot allowed={row.pro} />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <EntitlementDot allowed={row.owner} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6">
        <h2 className="text-sm font-semibold text-[#111] uppercase tracking-wider mb-4">
          Route Crawler
        </h2>
        <p className="text-sm text-[#808090] mb-4">
          Click a link to open the route with audit mode enabled for the selected plan/role.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {AUDIT_ROUTES.map((route) => (
            <a
              key={route.path}
              href={`${route.path}?audit=1&plan=${selectedPlan}&role=${selectedRole}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 rounded-xl border border-[#e2e2e2] bg-[#fafafa] px-4 py-3 hover:border-blue-300 transition group"
            >
              <div>
                <div className="text-sm font-medium text-[#111]">
                  {route.label}
                </div>
                <div className="text-xs text-[#808090]">{route.path}</div>
              </div>
              <ExternalLink className="h-4 w-4 text-[#c0c0c0] group-hover:text-blue-500 transition" />
            </a>
          ))}
        </div>
      </div>

      {audit.logs.length > 0 && (
        <div className="rounded-2xl border border-[#e8e8e8] bg-white overflow-hidden">
          <div className="px-6 py-4 border-b border-[#e8e8e8] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111] uppercase tracking-wider">
              Component Self-Reports ({audit.logs.length})
            </h2>
            <button
              onClick={() => audit.clearLogs()}
              className="flex items-center gap-1.5 text-xs text-[#808090] hover:text-red-500 transition"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#e8e8e8]">
                  <th className="text-left px-6 py-3 text-[#808090] font-medium">Feature</th>
                  <th className="text-left px-4 py-3 text-[#808090] font-medium">Component</th>
                  <th className="text-center px-4 py-3 text-[#808090] font-medium">Access</th>
                </tr>
              </thead>
              <tbody>
                {audit.logs.map((log, i) => (
                  <tr key={i} className="border-b border-[#f0f0f0]">
                    <td className="px-6 py-2.5 text-[#111] font-medium">
                      {log.featureKey}
                    </td>
                    <td className="px-4 py-2.5 text-[#808090] font-mono text-xs">
                      {log.componentName}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <AccessBadge allowed={log.allowed} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function AccessBadge({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span className="inline-block px-2 py-0.5 rounded-md bg-green-100 text-green-700 text-xs font-medium">
      allowed
    </span>
  ) : (
    <span className="inline-block px-2 py-0.5 rounded-md bg-red-100 text-red-700 text-xs font-medium">
      blocked
    </span>
  );
}

function EntitlementDot({ allowed }: { allowed: boolean }) {
  return (
    <span
      className={`inline-block h-3 w-3 rounded-full ${
        allowed
          ? "bg-green-500"
          : "bg-[#e0e0e0]"
      }`}
    />
  );
}
