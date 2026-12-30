import React from 'react';
import {
  BarChart3,
  Box,
  CalendarClock,
  CreditCard,
  FolderLock,
  Globe,
  GraduationCap,
  History,
  LayoutDashboard,
  Mail,
  MapPin,
  Target,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AppRoute, UserProfile } from '../../types/crm';

interface SidebarProps {
  activeRoute: AppRoute;
  onSelect: (route: AppRoute) => void;
  profile: UserProfile;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  unreadNotifications: number;
}

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible?: (p: UserProfile) => boolean;
}

const GROUPS: { heading: string; items: NavItem[] }[] = [
  {
    heading: 'Core CRM',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'leads', label: 'Leads Pipeline', icon: Target },
      { id: 'followups', label: 'Follow-ups', icon: CalendarClock },
      { id: 'contacts', label: 'Contacts & Clients', icon: Users },
    ],
  },
  {
    heading: 'Business Units',
    items: [
      {
        id: 'upskills',
        label: 'UpSkills Education',
        icon: GraduationCap,
        visible: (p) => p.role === 'SUPER_ADMIN' || p.workspaces.includes('UPSKILLS'),
      },
      {
        id: 'nextgen',
        label: 'NextGen Services',
        icon: Globe,
        visible: (p) => p.role === 'SUPER_ADMIN' || p.workspaces.includes('NEXTGEN'),
      },
    ],
  },
  {
    heading: 'Operations',
    items: [
      { id: 'payments', label: 'Payments & Ledger', icon: CreditCard },
      { id: 'vault', label: 'Document Vault', icon: FolderLock },
      {
        id: 'team',
        label: 'Employees & Roles',
        icon: UserCheck,
        visible: (p) => p.role === 'SUPER_ADMIN' || p.role === 'BRAND_ADMIN',
      },
      { id: 'reports', label: 'Reports & Export', icon: BarChart3 },
      {
        id: 'audit',
        label: 'Audit Trail',
        icon: History,
        visible: (p) => p.role === 'SUPER_ADMIN' || p.role === 'BRAND_ADMIN',
      },
    ],
  },
  {
    heading: 'Connected Views',
    items: [
      { id: 'workspace', label: 'Google Workspace', icon: Mail },
      { id: 'map', label: 'Partner Map', icon: MapPin },
      { id: 'spatial3d', label: '3D Operations Hub', icon: Box },
    ],
  },
];

export function Sidebar({
  activeRoute,
  onSelect,
  profile,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 w-60">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5">
        <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap">
          NextGen CRM
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden rounded-md p-1 text-slate-500 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {GROUPS.map((group) => {
          const items = group.items.filter((i) => !i.visible || i.visible(profile));
          if (items.length === 0) return null;
          return (
            <div key={group.heading}>
              <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-500">
                {group.heading}
              </p>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelect(item.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 px-4 py-3 text-xs">
        <p className="font-medium text-slate-900 truncate">{profile.displayName}</p>
        <p className="text-slate-500 truncate">
          {profile.role.replace(/_/g, ' ')}
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">{navContent}</aside>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden bg-slate-900/40"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          {navContent}
        </div>
      )}
    </>
  );
}
