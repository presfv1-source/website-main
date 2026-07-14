import type { WeeklyReportData } from "./weekly-report";
import { getAppUrl } from "@/lib/app-url";
import { renderEmailShell } from "@/lib/email/shell";
import { humanizeText } from "@/lib/humanize-status";

function trendArrow(current: number, prior: number): string {
  if (prior === 0 && current === 0) return "";
  if (prior === 0) return ` <span style="color:#16a34a;font-size:11px;">&#9650; new</span>`;
  const diff = current - prior;
  const pct = Math.round((diff / prior) * 100);
  if (diff > 0) return ` <span style="color:#16a34a;font-size:11px;">&#9650; +${pct}%</span>`;
  if (diff < 0) return ` <span style="color:#dc2626;font-size:11px;">&#9660; ${pct}%</span>`;
  return ` <span style="color:#888;font-size:11px;">&#8212; 0%</span>`;
}

function formatMinutes(min: number): string {
  if (min <= 0) return "—";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmtUsd(dollars: number): string {
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(1)}M`;
  if (dollars >= 1_000) return `$${Math.round(dollars / 1_000)}k`;
  return `$${dollars}`;
}

function fmtSeconds(s: number): string {
  if (s <= 0) return "—";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)}h`;
}

export function buildWeeklyReportEmailHtml(report: WeeklyReportData): string {
  const dateRange = `${fmtDate(report.periodStart)} – ${fmtDate(report.periodEnd)}`;
  const appUrl = getAppUrl();

  const sourceRows = report.sourceBreakdown
    .slice(0, 6)
    .map(
      (s) => `
      <tr>
        <td style="padding:6px 0;color:#111;font-size:13px;border-bottom:1px solid #f0f0f0;">${s.source}</td>
        <td style="padding:6px 0;color:#111;font-size:13px;text-align:center;border-bottom:1px solid #f0f0f0;">${s.count}</td>
        <td style="padding:6px 0;color:#111;font-size:13px;text-align:center;border-bottom:1px solid #f0f0f0;">${s.qualified}</td>
        <td style="padding:6px 0;font-size:13px;text-align:right;border-bottom:1px solid #f0f0f0;${s.qualRate >= 50 ? "color:#16a34a;font-weight:600;" : "color:#666;"}">${s.qualRate}%</td>
      </tr>`
    )
    .join("");

  const agentRows = report.agentStats
    .slice(0, 5)
    .map(
      (a) => `
      <tr>
        <td style="padding:6px 0;color:#111;font-size:13px;border-bottom:1px solid #f0f0f0;">${a.name}</td>
        <td style="padding:6px 0;color:#111;font-size:13px;text-align:center;border-bottom:1px solid #f0f0f0;">${a.assignedLeads}</td>
        <td style="padding:6px 0;color:#111;font-size:13px;text-align:center;border-bottom:1px solid #f0f0f0;">${a.qualifiedLeads}</td>
        <td style="padding:6px 0;font-size:13px;text-align:right;border-bottom:1px solid #f0f0f0;color:#666;">${a.avgResponseMinutes > 0 ? formatMinutes(a.avgResponseMinutes) : "—"}</td>
      </tr>`
    )
    .join("");

  const deadReasonRows = report.deadReasons
    .slice(0, 3)
    .map(
      (d) => `<span style="display:inline-block;background:#f5f5f5;border-radius:6px;padding:3px 10px;font-size:12px;color:#666;margin:2px 4px 2px 0;">${humanizeText(d.reason)} (${d.count})</span>`
    )
    .join("");

  const statsTable = `
    <table style="width:100%;border-collapse:separate;border-spacing:4px 0;margin-bottom:20px;">
      <tr>
        <td style="text-align:center;padding:14px 6px;background:#f8fafc;border-radius:8px;">
          <div style="font-size:24px;font-weight:700;color:#0f172a;">${report.totalLeads}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Leads${trendArrow(report.totalLeads, report.totalLeadsPrior)}</div>
        </td>
        <td style="text-align:center;padding:14px 6px;background:#f8fafc;border-radius:8px;">
          <div style="font-size:24px;font-weight:700;color:#16a34a;">${report.qualifiedLeads}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Qualified${trendArrow(report.qualifiedLeads, report.qualifiedLeadsPrior)}</div>
        </td>
        <td style="text-align:center;padding:14px 6px;background:#f8fafc;border-radius:8px;">
          <div style="font-size:24px;font-weight:700;color:#0f172a;">${report.appointmentCount}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Appts</div>
        </td>
        <td style="text-align:center;padding:14px 6px;background:#f8fafc;border-radius:8px;">
          <div style="font-size:24px;font-weight:700;color:#0f172a;">${report.convertedLeads}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Won${trendArrow(report.convertedLeads, report.convertedLeadsPrior)}</div>
        </td>
      </tr>
    </table>
  `;

  const metricsTable = `
    <table style="width:100%;border-collapse:collapse;margin-bottom:20px;">
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;"><span style="color:#888;font-size:12px;">Avg Qualification Time</span></td>
        <td style="padding:8px 0;text-align:right;border-bottom:1px solid #f0f0f0;"><span style="color:#111;font-size:13px;font-weight:600;">${formatMinutes(report.avgQualificationMinutes)}</span></td>
      </tr>
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;"><span style="color:#888;font-size:12px;">Leads Assigned to Agents</span></td>
        <td style="padding:8px 0;text-align:right;border-bottom:1px solid #f0f0f0;"><span style="color:#111;font-size:13px;font-weight:600;">${report.assignedLeads}</span></td>
      </tr>
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;"><span style="color:#888;font-size:12px;">Leads Gone Dead</span></td>
        <td style="padding:8px 0;text-align:right;border-bottom:1px solid #f0f0f0;"><span style="color:#111;font-size:13px;font-weight:600;">${report.deadLeads}${trendArrow(report.deadLeads, report.deadLeadsPrior)}</span></td>
      </tr>
      ${report.avgHandoffResponseMinutes > 0 ? `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;"><span style="color:#888;font-size:12px;">Avg Handoff Response Time</span></td>
        <td style="padding:8px 0;text-align:right;border-bottom:1px solid #f0f0f0;"><span style="color:#111;font-size:13px;font-weight:600;">${formatMinutes(report.avgHandoffResponseMinutes)}</span></td>
      </tr>` : ""}
      ${report.escalationCount > 0 ? `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0f0;"><span style="color:#888;font-size:12px;">Escalations (Slow Response)</span></td>
        <td style="padding:8px 0;text-align:right;border-bottom:1px solid #f0f0f0;"><span style="color:#f59e0b;font-size:13px;font-weight:600;">${report.escalationCount}</span></td>
      </tr>` : ""}
    </table>
  `;

  const sourcesSection = report.sourceBreakdown.length > 0 ? `
    <h3 style="font-size:13px;color:#0f172a;margin:20px 0 8px;font-weight:600;">Lead Sources</h3>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
      <tr>
        <th style="text-align:left;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Source</th>
        <th style="text-align:center;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Leads</th>
        <th style="text-align:center;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Qualified</th>
        <th style="text-align:right;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Qual %</th>
      </tr>
      ${sourceRows}
    </table>` : "";

  const agentsSection = report.agentStats.length > 0 ? `
    <h3 style="font-size:13px;color:#0f172a;margin:20px 0 8px;font-weight:600;">Agent Performance</h3>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
      <tr>
        <th style="text-align:left;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Agent</th>
        <th style="text-align:center;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Assigned</th>
        <th style="text-align:center;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Qualified</th>
        <th style="text-align:right;padding:6px 0;font-size:11px;color:#94a3b8;font-weight:500;border-bottom:1px solid #e8e8e8;">Avg Response</th>
      </tr>
      ${agentRows}
    </table>` : "";

  const deadSection = report.deadReasons.length > 0 ? `
    <h3 style="font-size:13px;color:#0f172a;margin:20px 0 8px;font-weight:600;">Top Dead Lead Reasons</h3>
    <div style="margin-bottom:16px;">${deadReasonRows}</div>` : "";

  const funnelSection = `
    <h3 style="font-size:13px;color:#0f172a;margin:20px 0 8px;font-weight:600;">Funnel</h3>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Leads received</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#111;font-size:13px;font-weight:600;">${report.leadsReceived}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Contacted by AI</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#111;font-size:13px;font-weight:600;">${report.contacted}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Replied</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#111;font-size:13px;font-weight:600;">${report.replied}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Qualified</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#111;font-size:13px;font-weight:600;">${report.qualified}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Assigned to agent</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#111;font-size:13px;font-weight:600;">${report.assigned}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Committed</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#16a34a;font-size:13px;font-weight:600;">${report.committed}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">First-response (avg / median)</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#111;font-size:13px;font-weight:600;">${fmtSeconds(report.firstResponseTimeAvgSec)} / ${fmtSeconds(report.firstResponseTimeMedianSec)}</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Agent follow-up SLA (≤ ${report.policyMeta.callbackSlaMins} min)</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:${report.agentFollowUpSlaMet.pct >= 70 ? "#16a34a" : "#f59e0b"};font-size:13px;font-weight:600;">${report.agentFollowUpSlaMet.met}/${report.agentFollowUpSlaMet.total} (${report.agentFollowUpSlaMet.pct}%)</td></tr>
      <tr><td style="padding:6px 0;border-bottom:1px solid #f0f0f0;color:#888;font-size:12px;">Estimated pipeline</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #f0f0f0;color:#3b82f6;font-size:13px;font-weight:600;">${fmtUsd(report.estimatedPipeline.dollars)}</td></tr>
    </table>`;

  const insightBlock = `
    <div style="background:#eff6ff;border-left:3px solid #3b82f6;padding:14px 18px;border-radius:4px;margin:20px 0;">
      <div style="font-size:11px;color:#3b82f6;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">AI Insight</div>
      <p style="margin:0;font-size:13px;color:#1e3a5f;line-height:1.5;">${report.aiInsight}</p>
    </div>
  `;

  const body = `${statsTable}${metricsTable}${sourcesSection}${agentsSection}${deadSection}${funnelSection}${insightBlock}`;

  return renderEmailShell({
    preheader: `${report.brokerageName} · ${dateRange} · ${report.qualifiedLeads} qualified`,
    headerLabel: "Weekly Report",
    eyebrow: "Performance report",
    title: report.brokerageName,
    subtitle: dateRange,
    body,
    cta: { label: "View Full Dashboard", href: `${appUrl}/app/analytics` },
    footer: { kind: "brokerage", brokerageName: report.brokerageName },
  });
}

export function buildWeeklyReportSubject(report: WeeklyReportData): string {
  const parts: string[] = [];
  if (report.qualifiedLeads > 0) parts.push(`${report.qualifiedLeads} qualified`);
  if (report.appointmentCount > 0) parts.push(`${report.appointmentCount} appt${report.appointmentCount !== 1 ? "s" : ""}`);
  if (report.convertedLeads > 0) parts.push(`${report.convertedLeads} won`);

  const metricSummary = parts.length > 0 ? ` — ${parts.join(", ")}` : "";
  let subject = `Weekly Report: ${report.brokerageName}${metricSummary}`;
  if (subject.length > 60) {
    subject = `Weekly Report: ${report.brokerageName}`;
    if (subject.length > 60) subject = subject.slice(0, 57) + "...";
  }
  return subject;
}
