import React, { useState } from 'react';
import {
  Building2,
  Eye,
  EyeOff,
  FolderLock,
  Globe,
  GraduationCap,
  KeyRound,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import {
  normalizeLoginIdentifier,
  TEAM_USERNAME_DOMAIN,
  WORKSPACE_ACCOUNT_EMAIL,
} from '../../lib/firebase';

interface SignedOutViewProps {
  onPasswordSignIn: (identifier: string, password: string) => Promise<void>;
  onPasswordRegister: (
    identifier: string,
    password: string,
    displayName?: string,
  ) => Promise<void>;
  onPasswordReset: (identifier: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  isSigningIn: boolean;
  notice?: string | null;
  noticeTone?: 'error' | 'success' | 'warning';
}

export function SignedOutView({
  onPasswordSignIn,
  onPasswordRegister,
  onPasswordReset,
  onGoogleSignIn,
  isSigningIn,
  notice,
  noticeTone = 'warning',
}: SignedOutViewProps) {
  const [mode, setMode] = useState<'signin' | 'setup' | 'reset'>('signin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const normalizedPreview =
    identifier.trim() && !identifier.includes('@')
      ? normalizeLoginIdentifier(identifier)
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'signin') {
      await onPasswordSignIn(identifier, password);
    } else if (mode === 'setup') {
      await onPasswordRegister(identifier, password, displayName);
    } else {
      await onPasswordReset(identifier);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <span className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap">
          NextGen CRM
        </span>
        <span className="text-xs text-slate-500 whitespace-nowrap">
          UpSkills by NextGen · NextGen Web Services
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 border border-slate-200 bg-white rounded-lg overflow-hidden">
          <section className="lg:col-span-6 p-8 lg:p-10 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-blue-700">Multi-brand operations console</p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 [text-wrap:balance]">
                Run both NextGen businesses from one workspace.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                Sign in with the team username and password. Connect{' '}
                <span className="font-mono text-xs text-slate-800">{WORKSPACE_ACCOUNT_EMAIL}</span>{' '}
                inside the app for all Google tools.
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-start gap-3">
                  <GraduationCap className="h-4 w-4 text-blue-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-slate-900">UpSkills by NextGen</p>
                    <p className="text-xs text-slate-500">Courses, batches, admissions, referrals</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Globe className="h-4 w-4 text-blue-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-slate-900">NextGen Web Services</p>
                    <p className="text-xs text-slate-500">Quotations, agreements, projects, tasks</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <FolderLock className="h-4 w-4 text-blue-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-slate-900">Company Gmail Linked</p>
                    <p className="text-xs text-slate-500">
                      Drive, Sheets, Gmail, Calendar, Docs &amp; Meet via {WORKSPACE_ACCOUNT_EMAIL}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <MapPin className="h-4 w-4 text-blue-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-slate-900">Territory &amp; 3D Hub</p>
                    <p className="text-xs text-slate-500">Google Maps pins and 3D metrics view</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 flex items-start gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
              <span>
                Passwords are verified directly by Firebase Authentication and never stored in app code.
              </span>
            </div>
          </section>

          <section className="lg:col-span-6 p-8 lg:p-10 bg-slate-50/70 flex flex-col justify-center">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900">
                <Building2 className="h-4 w-4 text-slate-700" />
                <h2 className="text-base font-semibold">
                  {mode === 'signin'
                    ? 'Employee Sign In'
                    : mode === 'setup'
                      ? 'First-Time Team Setup'
                      : 'Reset Password'}
                </h2>
              </div>
              <div className="flex gap-2 text-xs">
                {mode !== 'signin' && (
                  <button
                    type="button"
                    onClick={() => setMode('signin')}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    Back to Sign In
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMode('signin')}
                className={`flex-1 rounded px-3 py-1.5 font-medium transition-colors ${
                  mode === 'signin'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('setup')}
                className={`flex-1 rounded px-3 py-1.5 font-medium transition-colors ${
                  mode === 'setup'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Team Login
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              {mode === 'setup' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Display Name (optional)
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g., NextGen Staff Team"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Username or Email
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g., nextgen or team@company.com"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                {normalizedPreview && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Firebase account ID: <span className="font-mono">{normalizedPreview}</span>
                  </p>
                )}
                {!normalizedPreview && mode === 'setup' && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Plain usernames use <span className="font-mono">@{TEAM_USERNAME_DOMAIN}</span> automatically.
                  </p>
                )}
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700">Password</label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => setMode('reset')}
                        className="text-[11px] font-medium text-blue-700 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full rounded-md border border-slate-300 bg-white py-2 pl-3 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isSigningIn}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {isSigningIn
                  ? 'Please wait...'
                  : mode === 'signin'
                    ? 'Sign In'
                    : mode === 'setup'
                      ? 'Create Shared Team Login'
                      : 'Send Reset Link'}
              </button>
            </form>

            {notice && (
              <p
                className={`mt-4 rounded-md border px-3 py-2 text-xs ${
                  noticeTone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : noticeTone === 'error'
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                {notice}
              </p>
            )}

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Or Admin / Google Tools Login
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              onClick={() => void onGoogleSignIn()}
              disabled={isSigningIn}
              className="gsi-material-button w-full"
            >
              <div className="gsi-material-button-icon">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
            <p className="mt-2 text-center text-[11px] text-slate-500">
              Defaults to <span className="font-mono">{WORKSPACE_ACCOUNT_EMAIL}</span> for Admin &amp; Workspace tools
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
