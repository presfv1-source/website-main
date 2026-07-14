"use client";

import { useState, useEffect } from "react";
import { Mail, MessageSquare, ChevronDown, ChevronUp, Filter, Search, CheckCircle2, XCircle } from "lucide-react";
import { formatTimestamp } from "./helpers";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface NotificationRow {
  id: number;
  leadId: string;
  recipientUserId: string | null;
  channel: string;
  status: string;
  errorMessage: string | null;
  subject: string | null;
  body: string | null;
  sentAt: string;
  leadName: string | null;
  leadPhone: string | null;
  recipientEmail: string | null;
  brokerageName: string | null;
}

interface NotificationLogsProps {
  notifications: NotificationRow[];
  expanded: boolean;
  onToggle: () => void;
}

function isHtml(str: string): boolean {
  return /<[a-z][\s\S]*>/i.test(str);
}

function SafeHtmlBody({ html }: { html: string }) {
  const [sanitized, setSanitized] = useState<string | null>(null);

  useEffect(() => {
    import("dompurify").then(({ default: DOMPurify }) => {
      setSanitized(DOMPurify.sanitize(html));
    });
  }, [html]);

  if (sanitized === null) {
    return (
      <div className="h-24 bg-gray-50 border border-gray-200 rounded-lg animate-pulse" />
    );
  }

  return (
    <div
      className="border border-gray-200 rounded-lg overflow-auto max-h-96 bg-white p-2 text-xs"
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
}

function NotificationDetailModal({
  notification,
  onClose,
}: {
  notification: NotificationRow;
  onClose: () => void;
}) {
  const hasContent = !!notification.subject || !!notification.body;
  const bodyIsHtml = notification.body ? isHtml(notification.body) : false;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {notification.channel === "email" ? (
              <Mail className="w-4 h-4 text-blue-600" />
            ) : (
              <MessageSquare className="w-4 h-4 text-emerald-600" />
            )}
            Notification Detail
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 bg-gray-50 rounded-lg p-4">
            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Time</span>
              <p className="text-gray-900 mt-0.5">{formatTimestamp(notification.sentAt)}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Channel</span>
              <p className="mt-0.5">
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                  notification.channel === "email"
                    ? "bg-blue-500/10 text-blue-600"
                    : "bg-emerald-500/10 text-emerald-600"
                }`}>
                  {notification.channel === "email" ? <Mail className="w-3 h-3" /> : <MessageSquare className="w-3 h-3" />}
                  {notification.channel}
                </span>
              </p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Status</span>
              <p className="mt-0.5">
                <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                  notification.status === "sent" ? "text-emerald-600" : "text-red-600"
                }`}>
                  {notification.status === "sent"
                    ? <CheckCircle2 className="w-3 h-3" />
                    : <XCircle className="w-3 h-3" />}
                  {notification.status}
                </span>
              </p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Brokerage</span>
              <p className="text-gray-900 mt-0.5">{notification.brokerageName ?? "—"}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Lead</span>
              <p className="text-gray-900 mt-0.5">
                {notification.leadName ?? "Unknown"}
                {notification.leadPhone && (
                  <span className="text-gray-400 ml-1 text-xs">{notification.leadPhone}</span>
                )}
              </p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Recipient</span>
              <p className="text-gray-900 mt-0.5 break-all">{notification.recipientEmail ?? "—"}</p>
            </div>
          </div>

          {notification.status === "failed" && notification.errorMessage && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4">
              <span className="text-xs font-medium text-red-600 uppercase tracking-wide">Error</span>
              <p className="text-red-700 mt-1 whitespace-pre-wrap break-words font-mono text-xs">
                {notification.errorMessage}
              </p>
            </div>
          )}

          {!hasContent ? (
            <div className="border border-dashed border-gray-200 rounded-lg p-6 text-center">
              <p className="text-gray-400 text-sm italic">Content not recorded for this entry</p>
            </div>
          ) : (
            <div className="space-y-3">
              {notification.subject && (
                <div>
                  <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">Subject</span>
                  <p className="text-gray-900 mt-1 font-medium">{notification.subject}</p>
                </div>
              )}
              {notification.body && (
                <div>
                  <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                    {notification.channel === "email" ? "Email Body" : "SMS Body"}
                  </span>
                  <div className="mt-2">
                    {bodyIsHtml ? (
                      <SafeHtmlBody html={notification.body} />
                    ) : (
                      <pre className="text-gray-800 text-xs whitespace-pre-wrap break-words bg-gray-50 border border-gray-200 rounded-lg p-4 font-sans leading-relaxed max-h-80 overflow-y-auto">
                        {notification.body}
                      </pre>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NotificationLogs({ notifications, expanded, onToggle }: NotificationLogsProps) {
  const [notifFilter, setNotifFilter] = useState({
    channel: "",
    status: "",
    search: "",
    brokerage: "",
    dateFrom: "",
    dateTo: "",
  });
  const [selectedNotification, setSelectedNotification] = useState<NotificationRow | null>(null);

  const filteredNotifications = notifications.filter((n) => {
    if (notifFilter.channel && n.channel !== notifFilter.channel) return false;
    if (notifFilter.status && n.status !== notifFilter.status) return false;
    if (notifFilter.brokerage && n.brokerageName !== notifFilter.brokerage) return false;
    if (notifFilter.dateFrom) {
      const from = new Date(notifFilter.dateFrom).getTime();
      if (new Date(n.sentAt).getTime() < from) return false;
    }
    if (notifFilter.dateTo) {
      const to = new Date(notifFilter.dateTo).getTime() + 86400000;
      if (new Date(n.sentAt).getTime() > to) return false;
    }
    if (notifFilter.search) {
      const q = notifFilter.search.toLowerCase();
      return (
        (n.leadName?.toLowerCase().includes(q)) ||
        (n.brokerageName?.toLowerCase().includes(q)) ||
        (n.recipientEmail?.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const brokerageNames = [...new Set(notifications.map((n) => n.brokerageName).filter(Boolean))] as string[];

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <button
          onClick={onToggle}
          className="w-full flex items-center justify-between px-5 py-4 hover:bg-gray-50/50 transition-colors"
        >
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <Mail className="w-5 h-5 text-purple-600" />
            Notification Logs
            <span className="text-sm font-normal text-gray-400">({notifications.length})</span>
          </h2>
          {expanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
        </button>
        {expanded && (
          <>
            <div className="px-5 py-3 border-t border-gray-100 flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-gray-400" />
                <select
                  value={notifFilter.brokerage}
                  onChange={(e) => setNotifFilter((p) => ({ ...p, brokerage: e.target.value }))}
                  className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700"
                >
                  <option value="">All brokerages</option>
                  {brokerageNames.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <select
                  value={notifFilter.channel}
                  onChange={(e) => setNotifFilter((p) => ({ ...p, channel: e.target.value }))}
                  className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700"
                >
                  <option value="">All channels</option>
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                </select>
                <select
                  value={notifFilter.status}
                  onChange={(e) => setNotifFilter((p) => ({ ...p, status: e.target.value }))}
                  className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700"
                >
                  <option value="">All statuses</option>
                  <option value="sent">Sent</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={notifFilter.dateFrom}
                  onChange={(e) => setNotifFilter((p) => ({ ...p, dateFrom: e.target.value }))}
                  className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700"
                />
                <span className="text-xs text-gray-400">to</span>
                <input
                  type="date"
                  value={notifFilter.dateTo}
                  onChange={(e) => setNotifFilter((p) => ({ ...p, dateTo: e.target.value }))}
                  className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700"
                />
              </div>
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search by lead, brokerage, or email..."
                  value={notifFilter.search}
                  onChange={(e) => setNotifFilter((p) => ({ ...p, search: e.target.value }))}
                  className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white text-gray-700 w-64"
                />
              </div>
            </div>
            <div className="overflow-x-auto border-t border-gray-100">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Time</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Brokerage</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Lead</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Recipient</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Channel</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Status</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-500">Error</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredNotifications.map((n) => (
                    <tr
                      key={n.id}
                      tabIndex={0}
                      role="button"
                      aria-label={`View details for ${n.channel} notification to ${n.recipientEmail ?? "unknown"} on ${formatTimestamp(n.sentAt)}`}
                      className="border-b border-gray-50 hover:bg-purple-50/40 focus-visible:outline-none focus-visible:bg-purple-50/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-400 transition-colors cursor-pointer"
                      onClick={() => setSelectedNotification(n)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedNotification(n);
                        }
                      }}
                    >
                      <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">{formatTimestamp(n.sentAt)}</td>
                      <td className="px-4 py-3 text-gray-700">{n.brokerageName ?? "—"}</td>
                      <td className="px-4 py-3">
                        <div>
                          <span className="text-gray-900">{n.leadName ?? "Unknown"}</span>
                          {n.leadPhone && <span className="text-gray-400 text-xs ml-1">{n.leadPhone}</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-600 text-xs">{n.recipientEmail ?? "—"}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                          n.channel === "email" ? "bg-blue-500/10 text-blue-600" : "bg-emerald-500/10 text-emerald-600"
                        }`}>
                          {n.channel === "email" ? <Mail className="w-3 h-3" /> : <MessageSquare className="w-3 h-3" />}
                          {n.channel}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                          n.status === "sent" ? "text-emerald-600" : "text-red-600"
                        }`}>
                          {n.status === "sent" ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                          {n.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-red-500 text-xs max-w-[200px] truncate">{n.errorMessage ?? "—"}</td>
                    </tr>
                  ))}
                  {filteredNotifications.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-gray-400">No notifications found</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {selectedNotification && (
        <NotificationDetailModal
          notification={selectedNotification}
          onClose={() => setSelectedNotification(null)}
        />
      )}
    </>
  );
}
