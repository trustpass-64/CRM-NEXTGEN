import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  KeyRound,
  LogOut,
  Menu,
  RefreshCw,
} from 'lucide-react';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAILS,
  changeCurrentPassword,
  connectWorkspaceAccount,
  db,
  emailPasswordRegister,
  emailPasswordSignIn,
  formatAuthError,
  getConnectedWorkspaceEmail,
  googleSignIn,
  hasActiveWorkspaceToken,
  initAuth,
  logout,
  sendPasswordReset,
  WORKSPACE_ACCOUNT_EMAIL,
} from './lib/firebase';
import { ensureUserProfile } from './lib/crmService';
import {
  AgreementRecord,
  AppRoute,
  AuditLogRecord,
  BatchRecord,
  BrandFilter,
  CommissionRecord,
  ContactRecord,
  CourseRecord,
  FolderRecord,
  FollowUpRecord,
  LeadRecord,
  NotificationRecord,
  PartnerRecord,
  PaymentRecord,
  ProjectRecord,
  QuotationRecord,
  StudentRecord,
  TaskRecord,
  UserProfile,
  VaultDocumentRecord,
} from './types/crm';
import { Sidebar } from './components/ui/Sidebar';
import { SignedOutView } from './components/ui/SignedOutView';
import { Modal } from './components/ui/Modal';
import { DashboardView } from './components/views/DashboardView';
import { LeadsView } from './components/views/LeadsView';
import { FollowUpsView } from './components/views/FollowUpsView';
import { ContactsView } from './components/views/ContactsView';
import { UpSkillsView } from './components/views/UpSkillsView';
import { NextGenView } from './components/views/NextGenView';
import { PaymentsView } from './components/views/PaymentsView';
import { VaultView } from './components/views/VaultView';
import { TeamView } from './components/views/TeamView';
import { ReportsView } from './components/views/ReportsView';
import { AuditView } from './components/views/AuditView';
import { WorkspaceView } from './components/views/WorkspaceView';

const PartnerMapView = React.lazy(() =>
  import('./components/views/PartnerMapView').then((m) => ({ default: m.PartnerMapView })),
);
const Spatial3DView = React.lazy(() =>
  import('./components/views/Spatial3DView').then((m) => ({ default: m.Spatial3DView })),
);

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authNoticeTone, setAuthNoticeTone] = useState<'error' | 'success' | 'warning'>('warning');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [connectedWorkspaceEmail, setConnectedWorkspaceEmail] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [connectingWorkspace, setConnectingWorkspace] = useState(false);

  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [brandFilter, setBrandFilter] = useState<BrandFilter>('ALL');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const toastCounter = useRef(0);

  // Scoped Firestore collections
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpRecord[]>([]);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [courses, setCourses] = useState<CourseRecord[]>([]);
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [partners, setPartners] = useState<PartnerRecord[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [documents, setDocuments] = useState<VaultDocumentRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);

  const notify = useCallback(
    (message: string, tone: 'success' | 'error' | 'info' = 'info') => {
      const id = ++toastCounter.current;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  useEffect(() => {
    const handler = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  useEffect(() => {
    const unsub = initAuth(
      async (user) => {
        try {
          const prof = await ensureUserProfile({
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
            emailVerified: user.emailVerified,
          });
          setProfile(prof);
          setConnectedWorkspaceEmail(getConnectedWorkspaceEmail());
          setAuthNotice(null);
          if (prof.role !== 'SUPER_ADMIN') {
            if (prof.workspaces.includes('UPSKILLS') && !prof.workspaces.includes('NEXTGEN')) {
              setBrandFilter('UPSKILLS');
            } else if (prof.workspaces.includes('NEXTGEN') && !prof.workspaces.includes('UPSKILLS')) {
              setBrandFilter('NEXTGEN');
            }
          }
        } catch (err) {
          setAuthNotice(formatAuthError(err));
          setAuthNoticeTone('error');
          setProfile(null);
        } finally {
          setIsCheckingAuth(false);
        }
      },
      () => {
        setProfile(null);
        setConnectedWorkspaceEmail(null);
        setWorkspaceError(null);
        setIsCheckingAuth(false);
      },
    );
    return () => unsub();
  }, []);

  const loadCollectionSafe = useCallback(
    async <T,>(
      collectionName: string,
      opts: {
        isSuper: boolean;
        workspaceFilter?: string[];
        userIdFilter?: string;
        max?: number;
      },
    ): Promise<T[]> => {
      try {
        const col = collection(db, collectionName);
        const maxDocs = opts.max ?? 100;
        let q;
        if (opts.userIdFilter) {
          q = query(col, where('userId', '==', opts.userIdFilter), limit(maxDocs));
        } else if (!opts.isSuper && opts.workspaceFilter) {
          if (opts.workspaceFilter.length === 0) return [];
          q = query(
            col,
            where('workspaceId', 'in', opts.workspaceFilter.slice(0, 10)),
            limit(maxDocs),
          );
        } else {
          q = query(col, limit(maxDocs));
        }
        const snap = await getDocs(q);
        return snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Record<string, unknown>),
        })) as T[];
      } catch (err) {
        console.warn(`Skipped loading ${collectionName}:`, err);
        return [];
      }
    },
    [],
  );

  const loadAllData = useCallback(async () => {
    if (!profile) return;
    setLoadingData(true);
    setDataError(null);
    const isSuper = profile.role === 'SUPER_ADMIN';
    const isBrandAdmin = profile.role === 'BRAND_ADMIN';
    const bizWs = isSuper
      ? ['UPSKILLS', 'NEXTGEN']
      : profile.workspaces.filter((w) => w === 'UPSKILLS' || w === 'NEXTGEN');
    const allWs = isSuper ? ['UPSKILLS', 'NEXTGEN', 'COMMON'] : profile.workspaces;
    const canUpskills = isSuper || profile.workspaces.includes('UPSKILLS');
    const canNextGen = isSuper || profile.workspaces.includes('NEXTGEN');

    try {
      const [
        leadsRes,
        followUpsRes,
        contactsRes,
        coursesRes,
        batchesRes,
        studentsRes,
        partnersRes,
        commissionsRes,
        quotationsRes,
        agreementsRes,
        projectsRes,
        tasksRes,
        paymentsRes,
        foldersRes,
        docsRes,
        usersRes,
        notifRes,
        auditRes,
      ] = await Promise.all([
        loadCollectionSafe<LeadRecord>('leads', { isSuper, workspaceFilter: bizWs }),
        loadCollectionSafe<FollowUpRecord>('followUps', { isSuper, workspaceFilter: bizWs }),
        loadCollectionSafe<ContactRecord>('contacts', { isSuper, workspaceFilter: bizWs }),
        canUpskills
          ? loadCollectionSafe<CourseRecord>('courses', { isSuper, workspaceFilter: ['UPSKILLS'] })
          : Promise.resolve([]),
        canUpskills
          ? loadCollectionSafe<BatchRecord>('batches', { isSuper, workspaceFilter: ['UPSKILLS'] })
          : Promise.resolve([]),
        canUpskills
          ? loadCollectionSafe<StudentRecord>('students', { isSuper, workspaceFilter: ['UPSKILLS'] })
          : Promise.resolve([]),
        canUpskills
          ? loadCollectionSafe<PartnerRecord>('partners', { isSuper, workspaceFilter: ['UPSKILLS'] })
          : Promise.resolve([]),
        canUpskills
          ? loadCollectionSafe<CommissionRecord>('commissions', { isSuper, workspaceFilter: ['UPSKILLS'] })
          : Promise.resolve([]),
        canNextGen
          ? loadCollectionSafe<QuotationRecord>('quotations', { isSuper, workspaceFilter: ['NEXTGEN'] })
          : Promise.resolve([]),
        canNextGen
          ? loadCollectionSafe<AgreementRecord>('agreements', { isSuper, workspaceFilter: ['NEXTGEN'] })
          : Promise.resolve([]),
        canNextGen
          ? loadCollectionSafe<ProjectRecord>('projects', { isSuper, workspaceFilter: ['NEXTGEN'] })
          : Promise.resolve([]),
        loadCollectionSafe<TaskRecord>('tasks', { isSuper, workspaceFilter: bizWs }),
        loadCollectionSafe<PaymentRecord>('payments', { isSuper, workspaceFilter: bizWs }),
        loadCollectionSafe<FolderRecord>('folders', { isSuper, workspaceFilter: allWs }),
        loadCollectionSafe<VaultDocumentRecord>('documents', { isSuper, workspaceFilter: allWs }),
        isSuper || isBrandAdmin
          ? loadCollectionSafe<UserProfile>('users', { isSuper: true })
          : Promise.resolve([profile]),
        loadCollectionSafe<NotificationRecord>('notifications', {
          isSuper: false,
          userIdFilter: profile.uid,
          max: 40,
        }),
        isSuper || isBrandAdmin
          ? loadCollectionSafe<AuditLogRecord>('auditLogs', {
              isSuper,
              workspaceFilter: allWs,
              max: 100,
            })
          : Promise.resolve([]),
      ]);

      setLeads(leadsRes);
      setFollowUps(followUpsRes);
      setContacts(contactsRes);
      setCourses(coursesRes);
      setBatches(batchesRes);
      setStudents(studentsRes);
      setPartners(partnersRes);
      setCommissions(commissionsRes);
      setQuotations(quotationsRes);
      setAgreements(agreementsRes);
      setProjects(projectsRes);
      setTasks(tasksRes);
      setPayments(paymentsRes);
      setFolders(foldersRes);
      setDocuments(docsRes);
      setUsers(usersRes);
      setNotifications(notifRes);
      setAuditLogs(auditRes);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to fetch CRM records.');
    } finally {
      setLoadingData(false);
    }
  }, [profile, loadCollectionSafe]);

  useEffect(() => {
    if (profile) {
      void loadAllData();
    }
  }, [profile, loadAllData]);

  const handlePasswordSignIn = async (identifier: string, password: string) => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await emailPasswordSignIn(identifier, password);
    } catch (err) {
      setAuthNotice(formatAuthError(err));
      setAuthNoticeTone('error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handlePasswordRegister = async (
    identifier: string,
    password: string,
    displayName?: string,
  ) => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await emailPasswordRegister(identifier, password, displayName);
    } catch (err) {
      setAuthNotice(formatAuthError(err));
      setAuthNoticeTone('error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handlePasswordReset = async (identifier: string) => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await sendPasswordReset(identifier);
      setAuthNotice('Password reset link sent to your email inbox.');
      setAuthNoticeTone('success');
    } catch (err) {
      setAuthNotice(formatAuthError(err));
      setAuthNoticeTone('error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await googleSignIn();
    } catch (err) {
      setAuthNotice(formatAuthError(err));
      setAuthNoticeTone('error');
    } finally {
      setIsSigningIn(false);
    }
  };

  // Connect Google Workspace tools (nextgenwebserv@gmail.com) WITHOUT replacing employee CRM session
  const handleReconnectWorkspace = async () => {
    setConnectingWorkspace(true);
    setWorkspaceError(null);
    try {
      const { email, grantedScopes } = await connectWorkspaceAccount();
      setConnectedWorkspaceEmail(email);
      if (grantedScopes.length > 0 && grantedScopes.length < 8) {
        const msg = `Connected ${email || WORKSPACE_ACCOUNT_EMAIL}, but some Google tool permissions were skipped. Reconnect and tap "Select all" on Google's permission screen.`;
        setWorkspaceError(msg);
        notify(msg, 'info');
      } else if (email && email.toLowerCase() !== WORKSPACE_ACCOUNT_EMAIL.toLowerCase()) {
        notify(
          `Connected as ${email}. Switch to ${WORKSPACE_ACCOUNT_EMAIL} if you want to use the company account.`,
          'info',
        );
      } else {
        notify(`Connected ${email || WORKSPACE_ACCOUNT_EMAIL} for all Google tools.`, 'success');
      }
    } catch (err) {
      const msg = formatAuthError(err);
      setConnectedWorkspaceEmail(getConnectedWorkspaceEmail());
      setWorkspaceError(msg);
      notify(msg, 'error');
    } finally {
      setConnectingWorkspace(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      notify('Passwords do not match.', 'error');
      return;
    }
    setChangingPw(true);
    try {
      await changeCurrentPassword(newPassword);
      setPwModalOpen(false);
      setNewPassword('');
      setConfirmPassword('');
      notify('Password updated successfully.', 'success');
    } catch (err) {
      notify(formatAuthError(err), 'error');
    } finally {
      setChangingPw(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setProfile(null);
    setConnectedWorkspaceEmail(null);
    setWorkspaceError(null);
    setLeads([]);
    setPayments([]);
    setContacts([]);
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const markNotificationRead = async (n: NotificationRecord) => {
    if (n.read) return;
    try {
      await updateDoc(doc(db, 'notifications', n.id), { read: true });
      setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)));
    } catch {
      // ignore read toggle failure silently
    }
  };

  const userWorkspaces = profile?.workspaces ?? [];
  const canSeeBothBrands =
    profile?.role === 'SUPER_ADMIN' ||
    (userWorkspaces.includes('UPSKILLS') && userWorkspaces.includes('NEXTGEN'));

  const isCommonOnly =
    profile !== null &&
    profile.role !== 'SUPER_ADMIN' &&
    !userWorkspaces.includes('UPSKILLS') &&
    !userWorkspaces.includes('NEXTGEN');

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-sm text-slate-600">Loading NextGen CRM...</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <SignedOutView
        onPasswordSignIn={handlePasswordSignIn}
        onPasswordRegister={handlePasswordRegister}
        onPasswordReset={handlePasswordReset}
        onGoogleSignIn={handleGoogleSignIn}
        isSigningIn={isSigningIn}
        notice={authNotice}
        noticeTone={authNoticeTone}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 flex items-center justify-center gap-2 border-b border-amber-300 bg-amber-100 px-4 py-2 text-xs font-medium text-amber-950"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Google Maps demo key quota limit or restriction reached. Territory map rendering may be paused until your own billing-enabled API key is attached.
          </span>
        </div>
      )}

      <div className="flex min-h-screen">
        <Sidebar
          activeRoute={activeRoute}
          onSelect={setActiveRoute}
          profile={profile}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          unreadNotifications={unreadCount}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-5 w-5" />
              </button>

              {canSeeBothBrands ? (
                <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                  {([
                    { id: 'ALL', label: 'All Brands' },
                    { id: 'UPSKILLS', label: 'UpSkills' },
                    { id: 'NEXTGEN', label: 'NextGen Web' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBrandFilter(opt.id)}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        brandFilter === opt.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-xs font-medium text-slate-600">
                  Workspace: {profile.workspaces.join(', ')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveRoute('workspace')}
                title={`Google Tools: ${
                  connectedWorkspaceEmail && hasActiveWorkspaceToken()
                    ? connectedWorkspaceEmail
                    : 'Not connected'
                }`}
                className={`hidden md:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                  hasActiveWorkspaceToken() &&
                  connectedWorkspaceEmail?.toLowerCase() === WORKSPACE_ACCOUNT_EMAIL.toLowerCase()
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {connectedWorkspaceEmail && hasActiveWorkspaceToken()
                  ? connectedWorkspaceEmail
                  : `Link ${WORKSPACE_ACCOUNT_EMAIL}`}
              </button>

              <button
                type="button"
                onClick={() => void loadAllData()}
                disabled={loadingData}
                title="Refresh records"
                className="rounded-md border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setPwModalOpen(true)}
                title="Change password"
                className="rounded-md border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Change password"
              >
                <KeyRound className="h-3.5 w-3.5" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative rounded-md border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                  aria-label="Notifications"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-700 px-1 font-mono text-[10px] font-semibold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 px-2 pb-2 pt-1">
                      <span className="text-xs font-semibold text-slate-900">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-[11px] text-slate-500 hover:text-slate-900"
                      >
                        Close
                      </button>
                    </div>
                    <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">
                          You are all caught up.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => void markNotificationRead(n)}
                            className={`flex w-full items-start gap-2 px-2 py-2.5 text-left hover:bg-slate-50 ${
                              n.read ? 'opacity-65' : ''
                            }`}
                          >
                            <CheckCheck
                              className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                n.read ? 'text-slate-400' : 'text-blue-700'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-slate-900">
                                {n.title}
                              </div>
                              <div className="text-[11px] text-slate-600">{n.message}</div>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
            {isCommonOnly && (
              <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
                Your account (<span className="font-mono">{profile.email}</span>) is currently assigned only to the{' '}
                <strong>COMMON</strong> workspace. Sign in as a Super Admin (
                <span className="font-mono">{BOOTSTRAP_SUPER_ADMIN_EMAILS.join(' or ')}</span>) and open{' '}
                <strong>Employees &amp; Roles</strong> to grant access to <strong>UPSKILLS</strong> and{' '}
                <strong>NEXTGEN</strong>.
              </div>
            )}

            {dataError && (
              <div className="mb-4 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                <span>{dataError}</span>
                <button
                  type="button"
                  onClick={() => void loadAllData()}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              </div>
            )}

            {activeRoute === 'dashboard' && (
              <DashboardView
                brandFilter={brandFilter}
                leads={leads}
                contacts={contacts}
                followUps={followUps}
                payments={payments}
                projects={projects}
                students={students}
                onNavigate={setActiveRoute}
              />
            )}

            {activeRoute === 'leads' && (
              <LeadsView
                profile={profile}
                brandFilter={brandFilter}
                leads={leads}
                onRefresh={() => void loadAllData()}
                onNotify={notify}
              />
            )}

            {activeRoute === 'followups' && (
              <FollowUpsView
                profile={profile}
                brandFilter={brandFilter}
                followUps={followUps}
                leads={leads}
                contacts={contacts}
                onRefresh={() => void loadAllData()}
                onNotify={notify}
              />
            )}

            {activeRoute === 'contacts' && (
              <ContactsView
                profile={profile}
                brandFilter={brandFilter}
                contacts={contacts}
                payments={payments}
                projects={projects}
                onRefresh={() => void loadAllData()}
                onNotify={notify}
              />
            )}

            {activeRoute === 'upskills' && (
              <UpSkillsView
                profile={profile}
                courses={courses}
                batches={batches}
                students={students}
                partners={partners}
                commissions={commissions}
                onRefresh={() => void loadAllData()}
                onNotify={notify}
              />
            )}

            {activeRoute === 'nextgen' && (
              <NextGenView
                profile={profile}
                quotations={quotations}
                agreements={agreements}
                projects={projects}
                tasks={tasks}
                onRefresh={() => void loadAllData()}
                onNotify={notify}
              />
            )}

            {activeRoute === 'payments' && (
              <PaymentsView
                profile={profile}
                brandFilter={brandFilter}
                payments={payments}
                students={students}
                projects={projects}
                onRefresh={loadAllData}
                onToast={notify}
              />
            )}

            {activeRoute === 'vault' && (
              <VaultView
                profile={profile}
                brandFilter={brandFilter}
                folders={folders}
                documents={documents}
                onRefresh={loadAllData}
                onReconnectWorkspace={handleReconnectWorkspace}
                onToast={notify}
              />
            )}

            {activeRoute === 'team' && (
              <TeamView
                profile={profile}
                users={users}
                leads={leads}
                followUps={followUps}
                tasks={tasks}
                onRefresh={loadAllData}
                onToast={notify}
              />
            )}

            {activeRoute === 'reports' && (
              <ReportsView
                brandFilter={brandFilter}
                leads={leads}
                payments={payments}
                students={students}
                projects={projects}
                onReconnectWorkspace={handleReconnectWorkspace}
                onToast={notify}
              />
            )}

            {activeRoute === 'audit' && (
              <AuditView
                profile={profile}
                brandFilter={brandFilter}
                auditLogs={auditLogs}
              />
            )}

            {activeRoute === 'workspace' && (
              <WorkspaceView
                leads={leads}
                payments={payments}
                connectedWorkspaceEmail={connectedWorkspaceEmail}
                workspaceError={workspaceError}
                connectingWorkspace={connectingWorkspace}
                onReconnectWorkspace={handleReconnectWorkspace}
                onClearWorkspaceError={() => setWorkspaceError(null)}
                onToast={notify}
              />
            )}

            {activeRoute === 'map' && (
              <React.Suspense
                fallback={
                  <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                    Loading Territory Map...
                  </div>
                }
              >
                <PartnerMapView
                  brandFilter={brandFilter}
                  partners={partners}
                  leads={leads}
                  contacts={contacts}
                />
              </React.Suspense>
            )}

            {activeRoute === 'spatial3d' && (
              <React.Suspense
                fallback={
                  <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                    Loading 3D Operations Hub...
                  </div>
                }
              >
                <Spatial3DView
                  leads={leads}
                  payments={payments}
                  courses={courses}
                  students={students}
                  projects={projects}
                  quotations={quotations}
                />
              </React.Suspense>
            )}
          </main>
        </div>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={pwModalOpen}
        onClose={() => setPwModalOpen(false)}
        title="Change Account Password"
        subtitle={`Update password for ${profile.email}`}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">New Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Confirm Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPwModalOpen(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={changingPw}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {changingPw ? 'Saving...' : 'Update Password'}
            </button>
          </div>
        </form>
      </Modal>

      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-md border px-4 py-2.5 text-xs font-medium shadow-lg ${
                t.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : t.tone === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
