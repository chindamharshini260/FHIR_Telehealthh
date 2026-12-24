import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  Bell,
  Calendar,
  ClipboardList,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { useAuth } from "../context/AuthContext";
import { apiFetch, parseJsonResponse } from "../services/api";

interface NotificationItem {
  id: string;
  title: string;
  description: string;
  time: string;
  severity: "info" | "warning" | "success";
  path: string;
}

interface AppShellProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}

export function AppShell({ title, subtitle, action, children }: AppShellProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, onboardingCompleted, authLoading, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const role = (user?.role || "").toLowerCase().trim();

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/login", { replace: true });
      return;
    }
    if (role === "patient" && !onboardingCompleted && location.pathname !== "/onboarding") {
      navigate("/onboarding", { replace: true });
    }
  }, [authLoading, user, role, onboardingCompleted, location.pathname, navigate]);

  useEffect(() => {
    if (!user?.id) {
      setNotifications([]);
      return;
    }
    let active = true;
    apiFetch("/api/notifications")
      .then((res) => (res.ok ? parseJsonResponse(res) : []))
      .then((data) => {
        if (active && Array.isArray(data)) {
          setNotifications(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, role]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const navItems =
    role === "doctor"
      ? [
          { label: "Patient Overview", path: "/doctor", icon: Users },
          { label: "Appointments", path: "/doctor/appointments", icon: Calendar },
        ]
      : role === "admin"
      ? [
          { label: "Platform Overview", path: "/admin", icon: ShieldCheck },
        ]
      : role === "patient"
      ? [
          { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
          { label: "Health Monitoring", path: "/monitoring", icon: HeartPulse },
          { label: "Health Profile", path: "/conditions", icon: Activity },
          { label: "Health History", path: "/history", icon: ClipboardList },
          { label: "Health Trends", path: "/trends", icon: TrendingUp },
          { label: "Appointments", path: "/appointments", icon: Calendar },
        ]
      : [];

  const roleLabel =
    role === "doctor"
      ? "Doctor"
      : role === "admin"
      ? "Administrator"
      : role === "patient"
      ? "Patient"
      : "";

  const handleLogout = async () => {
    setNotifications([]);
    await logout();
    navigate("/", { replace: true });
  };

  const renderNavList = (onItemClick?: () => void) => (
    <nav className="flex flex-col gap-1 px-3 py-4" aria-label="Portal Navigation">
      <div className="px-3 pb-2 text-xs font-semibold tracking-wide text-[#64748B]">
        {roleLabel} Workspace
      </div>
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = location.pathname === item.path;
        return (
          <button
            key={item.path}
            type="button"
            onClick={() => {
              navigate(item.path);
              onItemClick?.();
            }}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap shrink-0 text-left focus-visible:outline-2 focus-visible:outline-[#2563EB] ${
              isActive
                ? "bg-[#EFF6FF] text-[#2563EB] font-semibold"
                : "text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#1E293B]"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-[#E2E8F0] z-30">
        <div className="h-16 flex items-center px-5 border-b border-[#E2E8F0]">
          <button
            type="button"
            onClick={() => navigate(navItems[0]?.path || "/")}
            className="text-left focus-visible:outline-2 focus-visible:outline-[#2563EB] rounded-lg"
          >
            <BrandLogo />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNavList()}</div>

        <div className="p-4 border-t border-[#E2E8F0]">
          <div className="rounded-lg bg-[#EFF6FF] p-3.5">
            <p className="text-xs font-semibold text-[#163B65]">HL7 FHIR R4 Connected</p>
            <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
              Standardized clinical data exchange and encrypted monitoring active.
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#163B65]/25"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full border-r border-[#E2E8F0] flex flex-col z-10">
            <div className="h-14 flex items-center justify-between px-4 border-b border-[#E2E8F0]">
              <BrandLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC]"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {renderNavList(() => setMobileMenuOpen(false))}
            </div>
            <div className="p-4 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC]"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white border-b border-[#E2E8F0] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC]"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#163B65] truncate">
                {title}
              </div>
              {subtitle && (
                <div className="hidden sm:block text-xs text-[#64748B] truncate">
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Functional Notifications Dropdown */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC] transition-colors focus-visible:outline-2 focus-visible:outline-[#2563EB]"
                aria-label={`Notifications (${notifications.length})`}
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-md bg-[#2563EB] px-1 text-[10px] font-bold text-white tabular-nums">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-[#E2E8F0] bg-white shadow-lg overflow-hidden z-40">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]">
                    <span className="text-xs font-semibold text-[#163B65]">
                      Notifications ({notifications.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[#64748B] hover:text-[#1E293B]"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0]">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-[#64748B]">
                        No active notifications at this time.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(n.path);
                          }}
                          className="w-full text-left px-4 py-3 hover:bg-[#F8FAFC] transition-colors block"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#1E293B] truncate">
                              {n.title}
                            </span>
                            <span className="text-[11px] text-[#64748B] tabular-nums shrink-0">
                              {n.time}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#64748B] line-clamp-2">
                            {n.description}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Info */}
            <div className="hidden sm:flex items-center gap-2.5 pl-2 border-l border-[#E2E8F0]">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EFF6FF] text-xs font-bold text-[#2563EB] shrink-0">
                {(user?.name || "U").charAt(0).toUpperCase()}
              </div>
              <div className="text-left leading-tight">
                <div className="text-xs font-semibold text-[#1E293B] whitespace-nowrap">
                  {user?.name || "User"}
                </div>
                <div className="text-[11px] text-[#64748B] whitespace-nowrap">
                  {roleLabel}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2563EB]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#64748B]" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1360px] w-full mx-auto">
          {action && (
            <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-[#163B65]">{title}</h1>
                {subtitle && (
                  <p className="mt-1 text-sm text-[#64748B]">{subtitle}</p>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">{action}</div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
