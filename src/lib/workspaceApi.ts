import { getAccessToken, refreshWorkspaceToken } from './firebase';

export class WorkspaceAuthError extends Error {
  constructor(message = 'Google Workspace authorization expired or missing. Please reconnect.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

async function wsFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  let token = getAccessToken();
  if (!token) {
    throw new WorkspaceAuthError();
  }
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    token = await refreshWorkspaceToken();
    if (!token) throw new WorkspaceAuthError();
    headers.set('Authorization', `Bearer ${token}`);
    res = await fetch(url, { ...options, headers });
  }
  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google API error (${res.status}): ${errText.slice(0, 200)}`);
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return {} as T;
}

// ---------- Google Drive ----------
export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export async function listDriveFiles(search?: string): Promise<DriveFile[]> {
  const qParts = ['trashed = false'];
  if (search?.trim()) {
    const safe = search.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${safe}'`);
  }
  const params = new URLSearchParams({
    pageSize: '30',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
    q: qParts.join(' and '),
    orderBy: 'modifiedTime desc',
  });
  const data = await wsFetch<{ files?: DriveFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
  );
  return data.files ?? [];
}

export async function uploadFileToDrive(file: File, folderName = 'NextGen CRM Vault'): Promise<DriveFile> {
  const metadata = {
    name: file.name,
    description: `Uploaded via ${folderName}`,
    mimeType: file.type || 'application/octet-stream',
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const params = new URLSearchParams({
    uploadType: 'multipart',
    fields: 'id,name,mimeType,size,modifiedTime,webViewLink',
  });
  return wsFetch<DriveFile>(
    `https://www.googleapis.com/upload/drive/v3/files?${params.toString()}`,
    { method: 'POST', body: form },
  );
}

// ---------- Google Sheets ----------
export async function exportReportToGoogleSheet(
  title: string,
  headers: string[],
  rows: (string | number)[][],
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const created = await wsFetch<{ spreadsheetId: string; spreadsheetUrl: string }>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: 'Report' } }],
      }),
    },
  );
  const values = [headers, ...rows];
  await wsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(created.spreadsheetId)}/values/${encodeURIComponent('Report!A1')}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      body: JSON.stringify({ values }),
    },
  );
  return created;
}

// ---------- Gmail ----------
export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export async function listRecentEmails(maxResults = 12): Promise<GmailMessageSummary[]> {
  const list = await wsFetch<{ messages?: { id: string; threadId: string }[] }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`,
  );
  const items = list.messages ?? [];
  const results = await Promise.all(
    items.slice(0, 10).map(async (m) => {
      const detail = await wsFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: { name: string; value: string }[] };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
      );
      const getHeader = (name: string) =>
        detail.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
      return {
        id: detail.id,
        threadId: detail.threadId,
        subject: getHeader('Subject') || '(No subject)',
        from: getHeader('From'),
        date: getHeader('Date'),
        snippet: detail.snippet ?? '',
      };
    }),
  );
  return results;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string }> {
  const raw = [
    `To: ${params.to.replace(/[\r\n]/g, '')}`,
    `Subject: ${params.subject.replace(/[\r\n]/g, '')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');
  return wsFetch<{ id: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      body: JSON.stringify({ raw: toBase64Url(raw) }),
    },
  );
}

// ---------- Google Calendar ----------
export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  htmlLink?: string;
  hangoutLink?: string;
}

export async function listUpcomingCalendarEvents(): Promise<CalendarEventItem[]> {
  const timeMin = new Date().toISOString();
  const params = new URLSearchParams({
    timeMin,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '15',
  });
  const data = await wsFetch<{
    items?: {
      id: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      htmlLink?: string;
      hangoutLink?: string;
    }[];
  }>(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`);

  return (data.items ?? []).map((item) => ({
    id: item.id,
    summary: item.summary || 'Untitled event',
    start: item.start?.dateTime || item.start?.date || '',
    end: item.end?.dateTime || item.end?.date || '',
    htmlLink: item.htmlLink,
    hangoutLink: item.hangoutLink,
  }));
}

export async function createCalendarEvent(params: {
  summary: string;
  description: string;
  startIso: string;
  endIso: string;
  attendeeEmail?: string;
  meetLink?: string;
}): Promise<{ id: string; htmlLink: string }> {
  const body: Record<string, unknown> = {
    summary: params.summary,
    description: params.meetLink
      ? `${params.description}\n\nGoogle Meet: ${params.meetLink}`
      : params.description,
    start: { dateTime: params.startIso },
    end: { dateTime: params.endIso },
  };
  if (params.attendeeEmail) {
    body.attendees = [{ email: params.attendeeEmail }];
  }
  return wsFetch<{ id: string; htmlLink: string }>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

// ---------- Google Docs ----------
export async function createGoogleDocWithContent(
  title: string,
  textContent: string,
): Promise<{ documentId: string; url: string }> {
  const doc = await wsFetch<{ documentId: string }>(
    'https://docs.googleapis.com/v1/documents',
    {
      method: 'POST',
      body: JSON.stringify({ title }),
    },
  );
  if (textContent.trim()) {
    await wsFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(doc.documentId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: textContent,
              },
            },
          ],
        }),
      },
    );
  }
  return {
    documentId: doc.documentId,
    url: `https://docs.google.com/document/d/${doc.documentId}/edit`,
  };
}

// ---------- Google Meet ----------
export async function createGoogleMeetSpace(): Promise<{ meetingUri: string; meetingCode?: string }> {
  const res = await wsFetch<{ meetingUri: string; meetingCode?: string }>(
    'https://meet.googleapis.com/v2/spaces',
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
  return res;
}
