import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Mail,
  RefreshCw,
  Send,
  ShieldCheck,
  Video,
  XCircle,
} from 'lucide-react';
import {
  LeadRecord,
  PaymentRecord,
} from '../../types/crm';
import {
  CalendarEventItem,
  createCalendarEvent,
  createGoogleDocWithContent,
  createGoogleMeetSpace,
  DriveFile,
  exportReportToGoogleSheet,
  GmailMessageSummary,
  inspectGrantedWorkspaceTools,
  listDriveFiles,
  listRecentEmails,
  listUpcomingCalendarEvents,
  sendGmailMessage,
  uploadFileToDrive,
  WorkspaceAuthError,
  WorkspaceToolCheck,
} from '../../lib/workspaceApi';
import { isSafeHttpUrl } from '../../lib/validation';
import { hasActiveWorkspaceToken, WORKSPACE_ACCOUNT_EMAIL } from '../../lib/firebase';
import { ConfirmDialog } from '../ui/Modal';

interface WorkspaceViewProps {
  leads: LeadRecord[];
  payments: PaymentRecord[];
  connectedWorkspaceEmail: string | null;
  workspaceError?: string | null;
  connectingWorkspace?: boolean;
  onReconnectWorkspace: () => Promise<void>;
  onClearWorkspaceError?: () => void;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

type WsTab = 'gmail' | 'drive' | 'calendar' | 'docs' | 'meet' | 'sheets';

const DEFAULT_TOOL_CHECKS: WorkspaceToolCheck[] = [
  { id: 'gmail', label: 'Gmail', scopeGranted: false },
  { id: 'drive', label: 'Google Drive', scopeGranted: false },
  { id: 'calendar', label: 'Calendar', scopeGranted: false },
  { id: 'docs', label: 'Google Docs', scopeGranted: false },
  { id: 'meet', label: 'Google Meet', scopeGranted: false },
  { id: 'sheets', label: 'Google Sheets', scopeGranted: false },
];

export function WorkspaceView({
  leads,
  payments,
  connectedWorkspaceEmail,
  workspaceError,
  connectingWorkspace = false,
  onReconnectWorkspace,
  onClearWorkspaceError,
  onToast,
}: WorkspaceViewProps) {
  const [tab, setTab] = useState<WsTab>('gmail');
  const [needsAuth, setNeedsAuth] = useState(false);
  const [loading, setLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [toolChecks, setToolChecks] = useState<WorkspaceToolCheck[]>(DEFAULT_TOOL_CHECKS);
  const [checkingTools, setCheckingTools] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);

  // Gmail
  const [emails, setEmails] = useState<GmailMessageSummary[]>([]);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  // Drive
  const [driveFiles, setDriveFiles] = useState<DriveFile[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [driveUploadFile, setDriveUploadFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Calendar
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [evSummary, setEvSummary] = useState('');
  const [evDescription, setEvDescription] = useState('');
  const [evDate, setEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evTime, setEvTime] = useState('10:00');
  const [evAttendee, setEvAttendee] = useState('');

  // Docs
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [lastDocUrl, setLastDocUrl] = useState<string | null>(null);

  // Meet
  const [meetUri, setMeetUri] = useState<string | null>(null);

  // Sheets
  const [sheetDataset, setSheetDataset] = useState<'leads' | 'payments'>('leads');
  const [sheetTitle, setSheetTitle] = useState(
    () => `NextGen CRM Export ${new Date().toISOString().slice(0, 10)}`,
  );
  const [lastSheetUrl, setLastSheetUrl] = useState<string | null>(null);

  // Confirmation dialog state
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  const runToolCheck = useCallback(async () => {
    setCheckingTools(true);
    try {
      const res = await inspectGrantedWorkspaceTools();
      setToolChecks(res.tools);
      setVerifiedEmail(res.email);
      setNeedsAuth(!hasActiveWorkspaceToken());
    } catch (err) {
      setToolChecks(DEFAULT_TOOL_CHECKS);
      setVerifiedEmail(null);
      if (err instanceof WorkspaceAuthError) {
        setNeedsAuth(true);
      } else {
        setInlineError(err instanceof Error ? err.message : 'Unable to verify Google tool permissions.');
      }
    } finally {
      setCheckingTools(false);
    }
  }, []);

  useEffect(() => {
    if (hasActiveWorkspaceToken()) {
      void runToolCheck();
    } else {
      setToolChecks(DEFAULT_TOOL_CHECKS);
      setVerifiedEmail(null);
    }
  }, [connectedWorkspaceEmail, runToolCheck]);

  function handleWsError(err: unknown, fallback: string) {
    if (err instanceof WorkspaceAuthError) {
      setNeedsAuth(true);
      setInlineError(err.message);
      onToast(`Connect ${WORKSPACE_ACCOUNT_EMAIL} to use Google Workspace tools.`, 'error');
    } else {
      const msg = err instanceof Error ? err.message : fallback;
      setInlineError(msg);
      onToast(msg, 'error');
    }
  }

  async function runConfirmedAction() {
    if (!pendingConfirm) return;
    setLoading(true);
    try {
      await pendingConfirm.action();
      setPendingConfirm(null);
    } catch (err) {
      handleWsError(err, 'Google Workspace operation failed.');
      setPendingConfirm(null);
    } finally {
      setLoading(false);
    }
  }

  async function loadEmails() {
    setLoading(true);
    setNeedsAuth(false);
    try {
      setEmails(await listRecentEmails(12));
    } catch (err) {
      handleWsError(err, 'Unable to load Gmail messages.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDrive() {
    setLoading(true);
    setNeedsAuth(false);
    try {
      setDriveFiles(await listDriveFiles(driveSearch));
    } catch (err) {
      handleWsError(err, 'Unable to load Google Drive files.');
    } finally {
      setLoading(false);
    }
  }

  async function loadEvents() {
    setLoading(true);
    setNeedsAuth(false);
    try {
      setEvents(await listUpcomingCalendarEvents());
    } catch (err) {
      handleWsError(err, 'Unable to load Google Calendar events.');
    } finally {
      setLoading(false);
    }
  }

  const tabs: { id: WsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'gmail', label: 'Gmail', icon: <Mail className="h-3.5 w-3.5" /> },
    { id: 'drive', label: 'Google Drive', icon: <HardDrive className="h-3.5 w-3.5" /> },
    { id: 'calendar', label: 'Calendar', icon: <Calendar className="h-3.5 w-3.5" /> },
    { id: 'docs', label: 'Google Docs', icon: <FileText className="h-3.5 w-3.5" /> },
    { id: 'meet', label: 'Google Meet', icon: <Video className="h-3.5 w-3.5" /> },
    { id: 'sheets', label: 'Google Sheets', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
  ];

  const liveEmail = verifiedEmail || connectedWorkspaceEmail;
  const hasLiveToken = hasActiveWorkspaceToken();
  const isCompanyGmail =
    hasLiveToken && liveEmail?.toLowerCase() === WORKSPACE_ACCOUNT_EMAIL.toLowerCase();
  const grantedCount = toolChecks.filter((t) => t.scopeGranted).length;
  const activeError = workspaceError || inlineError;

  async function handleConnectClick() {
    setInlineError(null);
    onClearWorkspaceError?.();
    await onReconnectWorkspace();
    await runToolCheck();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Google Workspace Hub</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            All Google tools (Gmail, Drive, Calendar, Docs, Meet, and Sheets) connect to{' '}
            <span className="font-mono text-xs font-medium text-slate-800">
              {WORKSPACE_ACCOUNT_EMAIL}
            </span>{' '}
            without changing your employee CRM login.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runToolCheck()}
            disabled={checkingTools || connectingWorkspace}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <ShieldCheck className={`h-3.5 w-3.5 ${checkingTools ? 'animate-pulse' : ''}`} />
            {checkingTools ? 'Checking...' : 'Check Tools'}
          </button>
          <button
            type="button"
            onClick={() => void handleConnectClick()}
            disabled={connectingWorkspace}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${connectingWorkspace ? 'animate-spin' : ''}`} />
            {connectingWorkspace
              ? 'Connecting...'
              : hasLiveToken
                ? `Switch / Reconnect (${WORKSPACE_ACCOUNT_EMAIL})`
                : `Connect ${WORKSPACE_ACCOUNT_EMAIL}`}
          </button>
        </div>
      </div>

      {/* Live connection banner */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-xs ${
          isCompanyGmail && grantedCount === 6
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : hasLiveToken
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-slate-200 bg-white text-slate-700'
        }`}
      >
        <span>
          {isCompanyGmail && grantedCount === 6
            ? `Connected for all 6 Google tools: ${liveEmail}`
            : hasLiveToken
              ? `Connected as ${liveEmail || 'Google account'} (${grantedCount}/6 tools granted). If any tool is missing, reconnect and tap "Select all" on Google's permission screen.`
              : `Google tools are not connected yet. Click "Connect ${WORKSPACE_ACCOUNT_EMAIL}" to authorize Gmail, Drive, Calendar, Docs, Meet, and Sheets.`}
        </span>
        <span className="font-mono text-[11px] font-medium">
          {grantedCount}/6 tools authorized
        </span>
      </div>

      {/* Persistent inline error diagnostics */}
      {activeError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div className="space-y-1">
                <div className="font-semibold">Connection / Tool Error</div>
                <p>{activeError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setInlineError(null);
                onClearWorkspaceError?.();
              }}
              className="shrink-0 text-[11px] font-medium text-rose-700 underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 6-Tool Live Authorization Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {toolChecks.map((tool) => (
          <button
            key={tool.id}
            type="button"
            onClick={() => setTab(tool.id)}
            className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors ${
              tab === tool.id
                ? 'border-blue-600 bg-blue-50/40'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <div className="flex w-full items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-900">{tool.label}</span>
              {tool.scopeGranted ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
            </div>
            <span
              className={`text-[11px] ${
                tool.scopeGranted ? 'text-emerald-700 font-medium' : 'text-slate-500'
              }`}
            >
              {tool.scopeGranted ? 'Authorized' : 'Not granted'}
            </span>
          </button>
        ))}
      </div>

      {/* Checklist shown whenever tools aren't all connected */}
      {(!hasLiveToken || grantedCount < 6) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <div className="font-semibold">Quick checklist if connection fails:</div>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-amber-900">
            <li>
              In <strong>Google Cloud Console → Google Auth Platform → Audience → Test users</strong> (project{' '}
              <span className="font-mono">My Project 14320</span>), tap <strong>+ Add users</strong> and add{' '}
              <span className="font-mono font-semibold">{WORKSPACE_ACCOUNT_EMAIL}</span>, then save.
            </li>
            <li>
              Allow pop-ups for this site in your browser, then tap <strong>Connect {WORKSPACE_ACCOUNT_EMAIL}</strong>.
            </li>
            <li>
              On Google&apos;s permission screen, tap <strong>Select all</strong> so all 6 tools (Gmail, Drive, Calendar, Docs, Meet, Sheets) turn green above.
            </li>
          </ol>
        </div>
      )}

      {needsAuth && !activeError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>
            Your in-memory Google Workspace token expired or was not granted. Reconnect to continue using live Workspace APIs.
          </span>
          <button
            type="button"
            onClick={() => void handleConnectClick()}
            className="rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
          >
            Authorize with Google
          </button>
        </div>
      )}

      {/* Segmented tabs */}
      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
              tab === t.id
                ? 'bg-blue-700 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Gmail */}
      {tab === 'gmail' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5">
            <h2 className="text-sm font-semibold text-slate-900">Compose Email</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!mailTo.trim() || !mailSubject.trim()) return;
                setPendingConfirm({
                  title: 'Send Gmail Message',
                  description: `Send email "${mailSubject.trim()}" to ${mailTo.trim()} from your Google account?`,
                  confirmLabel: 'Send Email',
                  action: async () => {
                    await sendGmailMessage({
                      to: mailTo.trim(),
                      subject: mailSubject.trim(),
                      body: mailBody,
                    });
                    setMailTo('');
                    setMailSubject('');
                    setMailBody('');
                    onToast('Email sent via Gmail.', 'success');
                  },
                });
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">To</label>
                <input
                  type="email"
                  required
                  value={mailTo}
                  onChange={(e) => setMailTo(e.target.value)}
                  placeholder="client@example.com"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Subject</label>
                <input
                  type="text"
                  required
                  value={mailSubject}
                  onChange={(e) => setMailSubject(e.target.value)}
                  placeholder="Follow-up on your inquiry"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Message</label>
                <textarea
                  rows={5}
                  value={mailBody}
                  onChange={(e) => setMailBody(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                Review & Send
              </button>
            </form>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent Inbox Messages</h2>
              <button
                type="button"
                onClick={loadEmails}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" />
                Load Inbox
              </button>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {emails.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  Click "Load Inbox" to fetch your latest Gmail messages.
                </p>
              ) : (
                emails.map((m) => (
                  <div key={m.id} className="py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="truncate text-sm font-medium text-slate-900">{m.subject}</div>
                      <span className="shrink-0 text-[11px] text-slate-400">{m.date.slice(0, 16)}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">{m.from}</div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">{m.snippet}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drive */}
      {tab === 'drive' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <input
              type="text"
              value={driveSearch}
              onChange={(e) => setDriveSearch(e.target.value)}
              placeholder="Search Google Drive file name..."
              className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={loadDrive}
              disabled={loading}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              Load Drive Files
            </button>
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <input
              ref={fileRef}
              type="file"
              onChange={(e) => setDriveUploadFile(e.target.files?.[0] ?? null)}
              className="text-xs text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium"
            />
            <button
              type="button"
              disabled={!driveUploadFile || loading}
              onClick={() => {
                if (!driveUploadFile) return;
                setPendingConfirm({
                  title: 'Upload File to Google Drive',
                  description: `Upload "${driveUploadFile.name}" directly to your Google Drive?`,
                  confirmLabel: 'Upload File',
                  action: async () => {
                    const uploaded = await uploadFileToDrive(driveUploadFile);
                    setDriveFiles((prev) => [uploaded, ...prev]);
                    setDriveUploadFile(null);
                    if (fileRef.current) fileRef.current.value = '';
                    onToast(`Uploaded ${uploaded.name} to Google Drive.`, 'success');
                  },
                });
              }}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Upload to Drive
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="divide-y divide-slate-100">
              {driveFiles.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No Drive files loaded yet. Click "Load Drive Files" to browse.
                </p>
              ) : (
                driveFiles.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">{f.name}</div>
                      <div className="text-[11px] text-slate-500">{f.mimeType}</div>
                    </div>
                    {isSafeHttpUrl(f.webViewLink) && (
                      <a
                        href={f.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        Open <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Calendar */}
      {tab === 'calendar' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5">
            <h2 className="text-sm font-semibold text-slate-900">Schedule Calendar Event</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!evSummary.trim()) return;
                const start = new Date(`${evDate}T${evTime}:00`);
                const end = new Date(start.getTime() + 45 * 60000);
                setPendingConfirm({
                  title: 'Create Google Calendar Event',
                  description: `Add "${evSummary.trim()}" on ${evDate} at ${evTime} to your primary Google Calendar?`,
                  confirmLabel: 'Create Event',
                  action: async () => {
                    const created = await createCalendarEvent({
                      summary: evSummary.trim(),
                      description: evDescription.trim() || 'Scheduled via NextGen CRM',
                      startIso: start.toISOString(),
                      endIso: end.toISOString(),
                      attendeeEmail: evAttendee.trim() || undefined,
                    });
                    setEvSummary('');
                    setEvDescription('');
                    setEvAttendee('');
                    onToast('Calendar event created.', 'success');
                    if (created.htmlLink) await loadEvents();
                  },
                });
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">Title</label>
                <input
                  type="text"
                  required
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Client Discovery Call"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Date</label>
                  <input
                    type="date"
                    required
                    value={evDate}
                    onChange={(e) => setEvDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Start Time</label>
                  <input
                    type="time"
                    required
                    value={evTime}
                    onChange={(e) => setEvTime(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Attendee Email (optional)</label>
                <input
                  type="email"
                  value={evAttendee}
                  onChange={(e) => setEvAttendee(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Description</label>
                <textarea
                  rows={3}
                  value={evDescription}
                  onChange={(e) => setEvDescription(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                Review & Create Event
              </button>
            </form>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Upcoming Events</h2>
              <button
                type="button"
                onClick={loadEvents}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" />
                Load Calendar
              </button>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {events.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  Click "Load Calendar" to fetch upcoming events.
                </p>
              ) : (
                events.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <div className="text-sm font-medium text-slate-900">{ev.summary}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {ev.start ? new Date(ev.start).toLocaleString() : '—'}
                      </div>
                    </div>
                    {isSafeHttpUrl(ev.htmlLink) && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        View <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Docs */}
      {tab === 'docs' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Create Google Doc</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Generate proposals, MOUs, meeting minutes, or onboarding guides directly in Google Docs.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!docTitle.trim()) return;
              setPendingConfirm({
                title: 'Create Google Doc',
                description: `Create a new Google Doc titled "${docTitle.trim()}" in your Drive?`,
                confirmLabel: 'Create Doc',
                action: async () => {
                  const res = await createGoogleDocWithContent(docTitle.trim(), docContent);
                  setLastDocUrl(res.url);
                  setDocTitle('');
                  setDocContent('');
                  onToast('Google Doc created successfully.', 'success');
                },
              });
            }}
            className="mt-4 max-w-2xl space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700">Document Title</label>
              <input
                type="text"
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="NextGen Proposal — Client Name"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Initial Content</label>
              <textarea
                rows={7}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Scope, deliverables, timelines, and commercial terms..."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              Review & Create Doc
            </button>
          </form>
          {lastDocUrl && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <span>Document created:</span>
              <a
                href={lastDocUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                Open Google Doc <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>
      )}

      {/* Meet */}
      {tab === 'meet' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Instant Google Meet Space</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Generate a live video meeting room for student counseling or client project reviews.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                setPendingConfirm({
                  title: 'Create Google Meet Space',
                  description: 'Provision a new Google Meet link under your Google Workspace account?',
                  confirmLabel: 'Create Meet Link',
                  action: async () => {
                    const space = await createGoogleMeetSpace();
                    setMeetUri(space.meetingUri);
                    onToast('Google Meet link created.', 'success');
                  },
                })
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              <Video className="h-3.5 w-3.5" />
              Generate Meet Link
            </button>
          </div>
          {meetUri && isSafeHttpUrl(meetUri) && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
              <span className="font-mono text-slate-800">{meetUri}</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(meetUri);
                  onToast('Meet link copied.', 'success');
                }}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
              >
                Copy
              </button>
              <a
                href={meetUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
              >
                Join <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>
      )}

      {/* Sheets */}
      {tab === 'sheets' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Export Live CRM Data to Google Sheets</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Push authorized CRM records straight into a new Google Spreadsheet.
          </p>
          <div className="mt-4 max-w-md space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Spreadsheet Title</label>
              <input
                type="text"
                value={sheetTitle}
                onChange={(e) => setSheetTitle(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Dataset</label>
              <select
                value={sheetDataset}
                onChange={(e) => setSheetDataset(e.target.value as 'leads' | 'payments')}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="leads">Leads ({leads.filter((l) => !l.archived).length} records)</option>
                <option value="payments">Payments Ledger ({payments.length} records)</option>
              </select>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                setPendingConfirm({
                  title: 'Export to Google Sheets',
                  description: `Create a new Google Sheet named "${sheetTitle}" with your current ${sheetDataset} records?`,
                  confirmLabel: 'Create Spreadsheet',
                  action: async () => {
                    const headers =
                      sheetDataset === 'leads'
                        ? ['Name', 'Brand', 'Mobile', 'Email', 'Source', 'Status', 'Value (INR)']
                        : ['Invoice', 'Brand', 'Type', 'Customer', 'Method', 'Status', 'Amount (INR)', 'Date'];
                    const rows =
                      sheetDataset === 'leads'
                        ? leads
                            .filter((l) => !l.archived)
                            .map((l) => [
                              l.fullName,
                              l.workspaceId,
                              l.mobile,
                              l.email || '',
                              l.source,
                              l.status,
                              (l.expectedValueCents / 100).toFixed(2),
                            ])
                        : payments.map((p) => [
                            p.invoiceNumber,
                            p.workspaceId,
                            p.entryType,
                            p.customerName,
                            p.method,
                            p.status,
                            (p.amountCents / 100).toFixed(2),
                            p.paymentDate,
                          ]);
                    const res = await exportReportToGoogleSheet(sheetTitle, headers, rows);
                    setLastSheetUrl(res.spreadsheetUrl);
                    onToast('Exported to Google Sheets.', 'success');
                  },
                })
              }
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              Review & Export
            </button>
          </div>
          {lastSheetUrl && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <span>Spreadsheet ready:</span>
              <a
                href={lastSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                Open Google Sheet <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={runConfirmedAction}
        title={pendingConfirm?.title ?? 'Confirm Action'}
        description={pendingConfirm?.description ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel ?? 'Confirm'}
        loading={loading}
      />
    </div>
  );
}
