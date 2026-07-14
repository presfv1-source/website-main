import type { MonthlyReportData } from "./monthly-report";
import { getAppUrl } from "@/lib/app-url";
import { renderEmailShell, escapeHtml, calloutBox } from "@/lib/email/shell";

function trendBadge(current: number, prior: number): string {
  if (prior === 0 && current === 0) return "";
  if (prior === 0) {
    return `<span style="color: #16a34a; font-size: 11px; font-weight: 600;">NEW</span>`;
  }
  const diff = current - prior;
  const pct = Math.round((diff / prior) * 100);
  if (diff === 0) return `<span style="color: #94a3b8; font-size: 11px;">no change</span>`;
  const color = diff > 0 ? "#16a34a" : "#dc2626";
  const arrow = diff > 0 ? "▲" : "▼";
  return `<span style="color: ${color}; font-size: 11px; font-weight: 600;">${arrow} ${Math.abs(pct)}%</span>`;
}

export function buildMonthlyReportHtml(data: MonthlyReportData): string {
  const appUrl = getAppUrl();

  const agentRows = data.agentStats
    .slice(0, 10)
    .map(
      (a) =>
        `<tr>
          <td style="padding: 10px 0; color: #111; font-size: 13px; border-bottom: 1px solid #f0f0f0;">${escapeHtml(a.name)}</td>
          <td style="padding: 10px 0; color: #6a6a6a; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0;">${a.assignedLeads}</td>
          <td style="padding: 10px 0; color: #6a6a6a; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0;">${a.qualifiedLeads}</td>
          <td style="padding: 10px 0; color: #16a34a; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0; font-weight: 600;">${a.convertedLeads}</td>
          <td style="padding: 10px 0; color: #6a6a6a; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0;">${a.avgResponseMinutes > 0 ? `${a.avgResponseMinutes}m` : "—"}</td>
        </tr>`
    )
    .join("");

  const sourceRows = data.sourceBreakdown
    .slice(0, 8)
    .map(
      (s) =>
        `<tr>
          <td style="padding: 10px 0; color: #111; font-size: 13px; border-bottom: 1px solid #f0f0f0; text-transform: capitalize;">${escapeHtml(s.source)}</td>
          <td style="padding: 10px 0; color: #6a6a6a; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0;">${s.count}</td>
          <td style="padding: 10px 0; color: #6a6a6a; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0;">${s.qualified}</td>
          <td style="padding: 10px 0; color: ${s.qualRate >= 40 ? "#16a34a" : s.qualRate >= 20 ? "#ca8a04" : "#6a6a6a"}; font-size: 13px; text-align: center; border-bottom: 1px solid #f0f0f0; font-weight: 600;">${s.qualRate}%</td>
        </tr>`
    )
    .join("");

  const highlightItems = data.highlights
    .map(
      (h) =>
        `<li style="color: #334155; font-size: 13px; line-height: 1.6; margin-bottom: 6px;">${escapeHtml(h)}</li>`
    )
    .join("");

  const responseLabel =
    data.medianResponseSeconds === 0
      ? "—"
      : data.medianResponseSeconds < 60
      ? `${Math.round(data.medianResponseSeconds)}s`
      : `${Math.round(data.medianResponseSeconds / 60)}m`;

  const stats = `
    <table style="width: 100%; border-collapse: separate; border-spacing: 6px 0; margin-bottom: 20px;">
      <tr>
        <td style="width: 25%; text-align: center; padding: 16px 6px; background: #f8fafc; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: 700; color: #0f172a;">${data.totalLeads}</div>
          <div style="font-size: 10px; color: #94a3b8; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.5px;">Leads</div>
          <div style="margin-top: 6px;">${trendBadge(data.totalLeads, data.totalLeadsPrior)}</div>
        </td>
        <td style="width: 25%; text-align: center; padding: 16px 6px; background: #f8fafc; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: 700; color: #16a34a;">${data.qualifiedLeads}</div>
          <div style="font-size: 10px; color: #94a3b8; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.5px;">Qualified</div>
          <div style="margin-top: 6px;">${trendBadge(data.qualifiedLeads, data.qualifiedLeadsPrior)}</div>
        </td>
        <td style="width: 25%; text-align: center; padding: 16px 6px; background: #f8fafc; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: 700; color: #2563eb;">${data.appointmentCount}</div>
          <div style="font-size: 10px; color: #94a3b8; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.5px;">Appts</div>
          <div style="margin-top: 6px;">${trendBadge(data.appointmentCount, data.appointmentCountPrior)}</div>
        </td>
        <td style="width: 25%; text-align: center; padding: 16px 6px; background: #f8fafc; border-radius: 8px;">
          <div style="font-size: 24px; font-weight: 700; color: #0f172a;">${responseLabel}</div>
          <div style="font-size: 10px; color: #94a3b8; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.5px;">Median Resp</div>
        </td>
      </tr>
    </table>
  `;

  const highlightsBlock = data.highlights.length > 0
    ? `<div style="background: #eff6ff; border-left: 3px solid #2563eb; padding: 14px 18px; border-radius: 4px; margin-bottom: 20px;">
         <p style="margin: 0 0 8px; color: #0f172a; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Highlights</p>
         <ul style="margin: 0; padding-left: 18px;">${highlightItems}</ul>
       </div>`
    : "";

  const agentSection = data.agentStats.length > 0
    ? `<h3 style="color: #0f172a; font-size: 13px; font-weight: 600; margin: 20px 0 8px; text-transform: uppercase; letter-spacing: 0.5px;">Agent Performance</h3>
       <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
         <tr>
           <th style="text-align: left; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Agent</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Assigned</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Qual</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Won</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Resp</th>
         </tr>
         ${agentRows}
       </table>`
    : "";

  const sourceSection = data.sourceBreakdown.length > 0
    ? `<h3 style="color: #0f172a; font-size: 13px; font-weight: 600; margin: 20px 0 8px; text-transform: uppercase; letter-spacing: 0.5px;">Lead Sources</h3>
       <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
         <tr>
           <th style="text-align: left; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Source</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Total</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Qual</th>
           <th style="text-align: center; padding: 6px 0; color: #94a3b8; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #e2e8f0;">Rate</th>
         </tr>
         ${sourceRows}
       </table>`
    : "";

  const body = `${stats}${highlightsBlock}${agentSection}${sourceSection}`;

  return renderEmailShell({
    preheader: `${data.brokerageName} · ${data.monthLabel} performance report`,
    headerLabel: "Monthly Report",
    eyebrow: "Performance report",
    title: data.brokerageName,
    subtitle: data.monthLabel,
    body,
    cta: { label: "View Full Performance", href: `${appUrl}/app/analytics` },
    footer: { kind: "brokerage", brokerageName: data.brokerageName },
  });
}
