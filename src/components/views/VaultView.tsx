import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ExternalLink,
  FileText,
  Folder,
  FolderPlus,
  HardDriveUpload,
  Link2,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  BrandFilter,
  DOCUMENT_CATEGORIES,
  DocumentCategory,
  FolderRecord,
  UserProfile,
  VaultDocumentRecord,
  WorkspaceId,
} from '../../types/crm';
import {
  documentMetaSchema,
  formatDateTime,
  generateSafeId,
  isSafeHttpUrl,
} from '../../lib/validation';
import { ensureDefaultVaultFolders, logAudit } from '../../lib/crmService';
import { listDriveFiles, uploadFileToDrive, WorkspaceAuthError } from '../../lib/workspaceApi';
import { ConfirmDialog, Modal } from '../ui/Modal';

interface VaultViewProps {
  profile: UserProfile;
  brandFilter: BrandFilter;
  folders: FolderRecord[];
  documents: VaultDocumentRecord[];
  onRefresh: () => Promise<void>;
  onReconnectWorkspace: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function VaultView({
  profile,
  brandFilter,
  folders,
  documents,
  onRefresh,
  onReconnectWorkspace,
  onToast,
}: VaultViewProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DocumentCategory>('ALL');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [showFolderModal, setShowFolderModal] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderWorkspace, setFolderWorkspace] = useState<WorkspaceId>('COMMON');
  const [folderToDelete, setFolderToDelete] = useState<FolderRecord | null>(null);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadWorkspace, setUploadWorkspace] = useState<WorkspaceId>('COMMON');
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('Business Documents');
  const [uploadFolderId, setUploadFolderId] = useState('');
  const [uploadName, setUploadName] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadTags, setUploadTags] = useState('');
  const [uploadUrl, setUploadUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [confirmUploadOpen, setConfirmUploadOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [workspaceNeedsAuth, setWorkspaceNeedsAuth] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [driveFiles, setDriveFiles] = useState<
    { id: string; name: string; mimeType: string; size?: string; webViewLink?: string }[]
  >([]);
  const [loadingDrive, setLoadingDrive] = useState(false);

  const allowedWorkspaces: WorkspaceId[] =
    profile.role === 'SUPER_ADMIN'
      ? ['UPSKILLS', 'NEXTGEN', 'COMMON']
      : (['UPSKILLS', 'NEXTGEN', 'COMMON'] as WorkspaceId[]).filter((ws) =>
          profile.workspaces.includes(ws),
        );

  const visibleFolders = useMemo(() => {
    return folders.filter((f) => {
      if (brandFilter === 'ALL') return true;
      return f.workspaceId === brandFilter || f.workspaceId === 'COMMON';
    });
  }, [folders, brandFilter]);

  const visibleDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (d.archived !== showArchived) return false;
      if (brandFilter !== 'ALL' && d.workspaceId !== brandFilter && d.workspaceId !== 'COMMON') {
        return false;
      }
      if (selectedFolderId !== 'ALL' && d.folderId !== selectedFolderId) return false;
      if (categoryFilter !== 'ALL' && d.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        (d.description ?? '').toLowerCase().includes(q) ||
        (d.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [documents, showArchived, brandFilter, selectedFolderId, categoryFilter, search]);

  async function handleInitFolders() {
    setSubmitting(true);
    try {
      await ensureDefaultVaultFolders(profile);
      await onRefresh();
      onToast('Default vault folders initialized.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create folders.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = folderName.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      const id = generateSafeId('fld');
      await setDoc(doc(db, 'folders', id), {
        workspaceId: folderWorkspace,
        name: trimmed.slice(0, 120),
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        workspaceId: folderWorkspace,
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'FOLDER_CREATED',
        entityType: 'Folder',
        entityId: id,
        summary: `Created vault folder "${trimmed}"`,
      });
      await onRefresh();
      setFolderName('');
      setShowFolderModal(false);
      onToast('Folder created.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create folder.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteFolder() {
    if (!folderToDelete) return;
    setSubmitting(true);
    try {
      await deleteDoc(doc(db, 'folders', folderToDelete.id));
      await logAudit({
        workspaceId: folderToDelete.workspaceId,
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'FOLDER_DELETED',
        entityType: 'Folder',
        entityId: folderToDelete.id,
        summary: `Deleted vault folder "${folderToDelete.name}"`,
      });
      if (selectedFolderId === folderToDelete.id) setSelectedFolderId('ALL');
      setFolderToDelete(null);
      await onRefresh();
      onToast('Folder deleted.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Only admins can delete folders.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function executeSaveDocument() {
    const tags = uploadTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);

    const parsed = documentMetaSchema.safeParse({
      workspaceId: uploadWorkspace,
      folderId: uploadFolderId || undefined,
      name: uploadName || selectedFile?.name || '',
      category: uploadCategory,
      description: uploadDescription || undefined,
      tags,
    });
    if (!parsed.success) {
      onToast(parsed.error.issues[0]?.message || 'Invalid document metadata.', 'error');
      return;
    }

    if (uploadUrl.trim() && !isSafeHttpUrl(uploadUrl.trim())) {
      onToast('Document link must start with https:// or http://', 'error');
      return;
    }

    setSubmitting(true);
    setWorkspaceNeedsAuth(false);
    try {
      let driveFileId: string | undefined;
      let webViewLink: string | undefined = uploadUrl.trim() || undefined;
      let mimeType: string | undefined;
      let sizeBytes: number | undefined;

      if (selectedFile) {
        const uploaded = await uploadFileToDrive(selectedFile, 'NextGen CRM Vault');
        driveFileId = uploaded.id;
        webViewLink = uploaded.webViewLink;
        mimeType = uploaded.mimeType;
        sizeBytes = uploaded.size ? Number(uploaded.size) : selectedFile.size;
      }

      const docId = generateSafeId('doc');
      await setDoc(doc(db, 'documents', docId), {
        workspaceId: parsed.data.workspaceId,
        ...(parsed.data.folderId ? { folderId: parsed.data.folderId } : {}),
        name: parsed.data.name,
        category: parsed.data.category,
        ...(parsed.data.description ? { description: parsed.data.description } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(mimeType ? { mimeType } : {}),
        ...(typeof sizeBytes === 'number' && Number.isFinite(sizeBytes)
          ? { sizeBytes: Math.min(sizeBytes, 500000000) }
          : {}),
        ...(driveFileId ? { driveFileId } : {}),
        ...(webViewLink ? { webViewLink } : {}),
        version: 1,
        archived: false,
        uploadedByName: profile.displayName,
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAudit({
        workspaceId: parsed.data.workspaceId,
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'DOCUMENT_ADDED',
        entityType: 'Document',
        entityId: docId,
        summary: `Added document "${parsed.data.name}" (${parsed.data.category})`,
      });

      await onRefresh();
      setConfirmUploadOpen(false);
      setShowUploadModal(false);
      setSelectedFile(null);
      setUploadName('');
      setUploadDescription('');
      setUploadTags('');
      setUploadUrl('');
      onToast(
        driveFileId
          ? 'Uploaded to Google Drive and indexed in Vault.'
          : 'Document added to Vault.',
        'success',
      );
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        setWorkspaceNeedsAuth(true);
        setConfirmUploadOpen(false);
        onToast('Google Drive authorization required. Please reconnect.', 'error');
      } else {
        onToast(err instanceof Error ? err.message : 'Unable to save document.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleArchive(item: VaultDocumentRecord) {
    try {
      await updateDoc(doc(db, 'documents', item.id), {
        archived: !item.archived,
        updatedAt: serverTimestamp(),
      });
      await onRefresh();
      onToast(item.archived ? 'Document restored.' : 'Document archived.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update document.', 'error');
    }
  }

  async function handleBrowseDrive() {
    setShowDrivePicker(true);
    setLoadingDrive(true);
    setWorkspaceNeedsAuth(false);
    try {
      const files = await listDriveFiles();
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        setWorkspaceNeedsAuth(true);
      } else {
        onToast(err instanceof Error ? err.message : 'Unable to read Google Drive.', 'error');
      }
    } finally {
      setLoadingDrive(false);
    }
  }

  const canDeleteFolders = profile.role === 'SUPER_ADMIN' || profile.role === 'BRAND_ADMIN';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Document Vault</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Workspace-isolated folders synced with Google Drive for agreements, invoices, and certificates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleBrowseDrive}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            Link from Drive
          </button>
          <button
            type="button"
            onClick={() => {
              setFolderWorkspace(
                brandFilter !== 'ALL' && allowedWorkspaces.includes(brandFilter)
                  ? brandFilter
                  : allowedWorkspaces[0] || 'COMMON',
              );
              setShowFolderModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Folder
          </button>
          <button
            type="button"
            onClick={() => {
              setUploadWorkspace(
                brandFilter !== 'ALL' && allowedWorkspaces.includes(brandFilter)
                  ? brandFilter
                  : allowedWorkspaces[0] || 'COMMON',
              );
              setUploadFolderId(selectedFolderId !== 'ALL' ? selectedFolderId : '');
              setSelectedFile(null);
              setUploadName('');
              setUploadUrl('');
              setWorkspaceNeedsAuth(false);
              setShowUploadModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
          >
            <HardDriveUpload className="h-3.5 w-3.5" />
            Upload Document
          </button>
        </div>
      </div>

      {workspaceNeedsAuth && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>Google Drive access token expired or not connected yet. Connect nextgenwebserv@gmail.com to continue.</span>
          <button
            type="button"
            onClick={async () => {
              await onReconnectWorkspace();
              setWorkspaceNeedsAuth(false);
            }}
            className="rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
          >
            Connect nextgenwebserv@gmail.com
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Folder sidebar */}
        <div className="rounded-lg border border-slate-200 bg-white p-3 lg:col-span-3">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Folders
            </span>
            {visibleFolders.length === 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={handleInitFolders}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Setup Defaults
              </button>
            )}
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedFolderId('ALL')}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs font-medium ${
                selectedFolderId === 'ALL'
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2">
                <Folder className="h-3.5 w-3.5" />
                All Documents
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                {documents.filter((d) => !d.archived).length}
              </span>
            </button>
            {visibleFolders.map((f) => {
              const count = documents.filter((d) => d.folderId === f.id && !d.archived).length;
              return (
                <div
                  key={f.id}
                  className={`group flex items-center justify-between rounded-md px-2.5 py-2 text-xs ${
                    selectedFolderId === f.id
                      ? 'bg-blue-50 font-medium text-blue-700'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedFolderId(f.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f.name}</span>
                  </button>
                  <div className="flex items-center gap-1.5 pl-2">
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {count}
                    </span>
                    {canDeleteFolders && (
                      <button
                        type="button"
                        onClick={() => setFolderToDelete(f)}
                        title="Delete folder"
                        className="opacity-0 text-slate-400 hover:text-rose-600 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Document list */}
        <div className="space-y-4 lg:col-span-9">
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search document name, notes, or tags..."
                className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | DocumentCategory)}
              className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Categories</option>
              {DOCUMENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium ${
                showArchived
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {showArchived ? 'Viewing Archived' : 'Archived'}
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Brand</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleDocs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-500">
                      No documents found. Upload a file to Google Drive or link an existing Drive document.
                    </td>
                  </tr>
                ) : (
                  visibleDocs.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                          <div>
                            <div className="font-medium text-slate-900">{d.name}</div>
                            {d.description && (
                              <div className="text-xs text-slate-500">{d.description}</div>
                            )}
                            {d.tags && d.tags.length > 0 && (
                              <div className="mt-1 text-[11px] text-slate-400">
                                {d.tags.map((t) => `#${t}`).join(' ')}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-700">
                        {d.workspaceId}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{d.category}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {formatDateTime(d.updatedAt, profile.timezone)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {isSafeHttpUrl(d.webViewLink) && (
                            <a
                              href={d.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Open
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleArchive(d)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {d.archived ? (
                              <>
                                <RotateCcw className="h-3 w-3" /> Restore
                              </>
                            ) : (
                              <>
                                <Archive className="h-3 w-3" /> Archive
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* New Folder Modal */}
      <Modal
        open={showFolderModal}
        onClose={() => setShowFolderModal(false)}
        title="Create Vault Folder"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateFolder} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Folder Name *</label>
            <input
              type="text"
              required
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="e.g., Partner MOUs"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Workspace</label>
            <select
              value={folderWorkspace}
              onChange={(e) => setFolderWorkspace(e.target.value as WorkspaceId)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            >
              {allowedWorkspaces.map((ws) => (
                <option key={ws} value={ws}>
                  {ws}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowFolderModal(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              Create
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload / Link Document Modal */}
      <Modal
        open={showUploadModal && !confirmUploadOpen}
        onClose={() => setShowUploadModal(false)}
        title="Add Document to Vault"
        subtitle="Upload directly to your Google Drive or attach an existing https:// link."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Workspace</label>
              <select
                value={uploadWorkspace}
                onChange={(e) => setUploadWorkspace(e.target.value as WorkspaceId)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {allowedWorkspaces.map((ws) => (
                  <option key={ws} value={ws}>
                    {ws}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Category</label>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Folder</label>
              <select
                value={uploadFolderId}
                onChange={(e) => setUploadFolderId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="">No specific folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    [{f.workspaceId}] {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Document Name *</label>
              <input
                type="text"
                value={uploadName}
                onChange={(e) => setUploadName(e.target.value)}
                placeholder="Defaults to file name"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Upload File to Google Drive (optional)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setSelectedFile(f);
                if (f && !uploadName) setUploadName(f.name);
              }}
              className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Or External Document URL (https://)
            </label>
            <input
              type="url"
              value={uploadUrl}
              onChange={(e) => setUploadUrl(e.target.value)}
              placeholder="https://drive.google.com/..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={2}
              value={uploadDescription}
              onChange={(e) => setUploadDescription(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Tags (comma separated, max 10)</label>
            <input
              type="text"
              value={uploadTags}
              onChange={(e) => setUploadTags(e.target.value)}
              placeholder="mou, signed, 2026"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowUploadModal(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setConfirmUploadOpen(true)}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              {selectedFile ? 'Continue to Upload' : 'Save Metadata'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Google Drive File Picker Modal */}
      <Modal
        open={showDrivePicker}
        onClose={() => setShowDrivePicker(false)}
        title="Link Existing Google Drive File"
        subtitle="Select a file from your Drive to index into the CRM Vault."
      >
        {loadingDrive ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading your Drive files...</p>
        ) : driveFiles.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            No Drive files found or Drive access needs reconnection.
          </p>
        ) : (
          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {driveFiles.map((file) => (
              <div key={file.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900">{file.name}</div>
                  <div className="text-[11px] text-slate-500">{file.mimeType}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowDrivePicker(false);
                    setUploadName(file.name);
                    setUploadUrl(file.webViewLink || '');
                    setSelectedFile(null);
                    setShowUploadModal(true);
                  }}
                  className="shrink-0 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                >
                  Select
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmUploadOpen}
        onCancel={() => setConfirmUploadOpen(false)}
        onConfirm={executeSaveDocument}
        title={selectedFile ? 'Confirm Google Drive Upload' : 'Save Vault Document'}
        description={
          selectedFile
            ? `Upload "${selectedFile.name}" to your Google Drive and save its metadata in the ${uploadWorkspace} vault?`
            : `Save "${uploadName}" to the ${uploadWorkspace} document vault?`
        }
        confirmLabel={selectedFile ? 'Upload & Save' : 'Save Document'}
        loading={submitting}
      />

      <ConfirmDialog
        open={Boolean(folderToDelete)}
        onCancel={() => setFolderToDelete(null)}
        onConfirm={handleDeleteFolder}
        title="Delete Vault Folder"
        description={`Delete folder "${folderToDelete?.name ?? ''}"? Documents inside will remain accessible under All Documents.`}
        confirmLabel="Delete Folder"
        destructive
        loading={submitting}
      />
    </div>
  );
}
