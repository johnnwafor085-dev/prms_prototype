/**
 * components/layout/DashboardShell.tsx
 *
 * Responsive authenticated application shell — Client Component.
 * Provides:
 *   - Collapsible desktop sidebar & slide-over mobile drawer
 *   - Role-filtered navigation items with active route indicators
 *   - Top header bar with dynamic page title/breadcrumb, role badge,
 *     and profile dropdown menu with logout
 */

"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { UserRole } from "@/types";
import { LOGIN_ROUTE } from "@/utils/constants";
import Badge from "@/components/ui/Badge";
import Dropdown from "@/components/ui/Dropdown";
import { DashboardRoleContext } from "@/components/layout/DashboardRoleContext";
import DemoWarningBanner from "@/components/layout/DemoWarningBanner";

interface DashboardShellProps {
  userRole: UserRole;
  userEmail: string;
  demoMode: boolean;
  children: React.ReactNode;
}

interface NavItem {
  label: string;
  href: string;
  roles: UserRole[];
  icon: string;
  section: "Main" | "Patient Care" | "Departments" | "Financial Management" | "Administration";
}

const NAV_ITEMS: NavItem[] = [
  {
    label: "Dashboard",
    href: "/dashboard",
    roles: [
      UserRole.ADMIN,
      UserRole.DOCTOR,
      UserRole.RECEPTIONIST,
      UserRole.PHARMACIST,
      UserRole.LABORATORY_TECHNICIAN,
    ],
    icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
    section: "Main",
  },
  {
    label: "Patient Search",
    href: "/dashboard/patients",
    roles: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST],
    icon: "M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z",
    section: "Patient Care",
  },
  {
    label: "Appointments",
    href: "/dashboard/appointments",
    roles: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST],
    icon: "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 012 2v13a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z",
    section: "Patient Care",
  },
  {
    label: "Register Patient",
    href: "/dashboard/patients/register",
    roles: [UserRole.ADMIN, UserRole.RECEPTIONIST],
    icon: "M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z",
    section: "Patient Care",
  },
  {
    label: "Patient Report",
    href: "/dashboard/reports/patients",
    roles: [UserRole.ADMIN],
    icon: "M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
    section: "Financial Management",
  },
  {
    label: "Administration",
    href: "/dashboard/administration",
    roles: [UserRole.ADMIN],
    icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
    section: "Administration",
  },
  {
    label: "Pharmacy",
    href: "/dashboard/pharmacy",
    roles: [UserRole.ADMIN, UserRole.PHARMACIST],
    icon: "M4 7h16M4 12h16M4 17h16",
    section: "Departments",
  },
  {
    label: "Laboratory",
    href: "/dashboard/laboratory",
    roles: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.LABORATORY_TECHNICIAN],
    icon: "M9 3h6m-5 0v7.5L5.5 18a2 2 0 001.8 3h9.4a2 2 0 001.8-3L14 10.5V3",
    section: "Departments",
  },
  {
    label: "Billing",
    href: "/dashboard/billing",
    roles: [UserRole.ADMIN, UserRole.RECEPTIONIST],
    icon: "M3 5h18v14H3V5zm4 4h6m-6 4h10m-10 3h4",
    section: "Financial Management",
  },
  {
    label: "Management Reports",
    href: "/dashboard/reports/management",
    roles: [UserRole.ADMIN],
    icon: "M4 19V9m4 10V5m4 14v-7m4 7V3m4 16H2",
    section: "Financial Management",
  },
];

const NAV_SECTIONS: readonly NavItem["section"][] = [
  "Main",
  "Patient Care",
  "Departments",
  "Financial Management",
  "Administration",
];

const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.ADMIN]: "Administrator",
  [UserRole.DOCTOR]: "Doctor",
  [UserRole.RECEPTIONIST]: "Receptionist",
  [UserRole.PHARMACIST]: "Pharmacist",
  [UserRole.LABORATORY_TECHNICIAN]: "Laboratory Technician",
};

const ROLE_BADGE_VARIANT: Record<UserRole, "primary" | "teal" | "neutral"> = {
  [UserRole.ADMIN]: "primary",
  [UserRole.DOCTOR]: "teal",
  [UserRole.RECEPTIONIST]: "neutral",
  [UserRole.PHARMACIST]: "teal",
  [UserRole.LABORATORY_TECHNICIAN]: "primary",
};

function getRoleLabel(role: string): string {
  return ROLE_LABELS[role as UserRole] ?? role;
}

function isNavItemVisible(
  itemRoles: readonly UserRole[],
  userRole: UserRole
): boolean {
  if (itemRoles.length === 0) return true;
  return itemRoles.includes(userRole);
}

function isNavActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  if (href === "/dashboard/patients") {
    return (
      pathname === "/dashboard/patients" ||
      (pathname.startsWith("/dashboard/patients/") &&
        pathname !== "/dashboard/patients/register")
    );
  }
  return pathname.startsWith(href);
}

interface PageMeta {
  title: string;
  section: string;
}

function getPageMeta(pathname: string): PageMeta {
  if (pathname === "/dashboard") {
    return { title: "Dashboard", section: "Overview" };
  }
  if (pathname === "/dashboard/patients/register") {
    return { title: "Register Patient", section: "Patients" };
  }
  if (pathname.endsWith("/edit")) {
    return { title: "Edit Patient Record", section: "Patients" };
  }
  if (pathname.startsWith("/dashboard/patients/")) {
    return { title: "Patient Record", section: "Patients" };
  }
  if (pathname === "/dashboard/patients") {
    return { title: "Patient Search", section: "Patients" };
  }
  if (pathname === "/dashboard/appointments") {
    return { title: "Appointments", section: "Scheduling" };
  }
  if (pathname.startsWith("/dashboard/administration")) {
    return { title: "Administration", section: "Hospital setup" };
  }
  if (pathname.startsWith("/dashboard/pharmacy")) {
    return { title: "Pharmacy", section: "Medication management" };
  }
  if (pathname.startsWith("/dashboard/laboratory")) {
    return { title: "Laboratory", section: "Testing and results" };
  }
  if (pathname.startsWith("/dashboard/billing")) {
    return { title: "Billing", section: "Finance" };
  }
  if (pathname.startsWith("/dashboard/reports/management")) {
    return { title: "Management Reports", section: "Analytics" };
  }
  if (pathname === "/dashboard/reports/patients") {
    return { title: "Patient Report", section: "Reports" };
  }
  return { title: "Workspace", section: "PRMS" };
}

export default function DashboardShell({
  userRole,
  userEmail,
  demoMode,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    isNavItemVisible(item.roles, userRole)
  );
  const pageMeta = getPageMeta(pathname);
  const initial = userEmail ? userEmail.charAt(0).toUpperCase() : "U";

  useGSAP(
    () => {
      if (!sidebarRef.current) return;
      gsap.to(sidebarRef.current, {
        width: sidebarCollapsed ? 80 : 256,
        duration: reducedMotion ? 0 : 0.24,
        ease: "power2.out",
      });
    },
    { dependencies: [sidebarCollapsed, reducedMotion], scope: sidebarRef }
  );

  useGSAP(
    () => {
      if (!contentRef.current || reducedMotion) return;
      gsap.fromTo(
        contentRef.current,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.22, ease: "power2.out" }
      );
    },
    { dependencies: [pathname, reducedMotion], scope: contentRef }
  );

  useEffect(() => {
    if (!mobileOpen) return;

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [mobileOpen]);

  async function handleSignOut() {
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push(LOGIN_ROUTE);
      router.refresh();
    }
  }

  function renderNavList(collapsed: boolean, onNavigate?: () => void) {
    const navigationId = collapsed ? "collapsed" : "expanded";
    return (
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
        {NAV_SECTIONS.map((section) => {
          const sectionItems = visibleNavItems.filter(
            (item) => item.section === section
          );
          if (sectionItems.length === 0) return null;
          return (
            <section key={section} className="mb-4 last:mb-0">
              {!collapsed && (
                <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {section}
                </p>
              )}
              <ul className="space-y-1">
                {sectionItems.map((item) => {
                  const active = isNavActive(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        title={collapsed ? item.label : undefined}
                        aria-current={active ? "page" : undefined}
                        className={[
                          "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600",
                          collapsed ? "justify-center" : "",
                          active
                            ? "text-blue-700"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                        ]
                          .join(" ")
                          .trim()}
                      >
                        {active && (
                          <motion.span
                            layoutId={`nav-active-${navigationId}`}
                            className="absolute inset-0 rounded-lg bg-blue-50"
                            transition={{ duration: reducedMotion ? 0 : 0.18 }}
                          />
                        )}
                        <svg
                          className={`relative h-5 w-5 shrink-0 transition-colors ${
                            active
                              ? "text-blue-700"
                              : "text-slate-400 group-hover:text-slate-600"
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d={item.icon}
                          />
                        </svg>
                        {!collapsed && (
                          <span className="relative truncate">{item.label}</span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </nav>
    );
  }

  return (
    <DashboardRoleContext.Provider value={userRole}>
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside
        ref={sidebarRef}
        style={{ width: sidebarCollapsed ? 80 : 256 }}
        className="hidden shrink-0 flex-col border-r border-slate-200 bg-white lg:flex"
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-700 shadow-xs">
              <svg
                className="h-5 w-5 text-white"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.25}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4v16m8-8H4"
                />
              </svg>
            </div>
            {!sidebarCollapsed && (
              <div className="leading-tight">
                <span className="block text-sm font-bold tracking-tight text-slate-900">
                  PRMS
                </span>
                <span className="block text-[11px] font-medium text-slate-500">
                  Healthcare Records
                </span>
              </div>
            )}
          </Link>

          <motion.button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            whileTap={reducedMotion ? undefined : { scale: 0.96 }}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <svg
              className={`h-4 w-4 transition-transform duration-200 ${
                sidebarCollapsed ? "rotate-180" : ""
              }`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 19l-7-7 7-7"
              />
            </svg>
          </motion.button>
        </div>

        {renderNavList(sidebarCollapsed)}

        <div className="border-t border-slate-200 p-3">
          <div
            className={`flex items-center gap-3 rounded-lg bg-slate-50 p-2.5 ${
              sidebarCollapsed ? "justify-center" : ""
            }`}
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">
              {initial}
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-slate-900">
                  {userEmail}
                </p>
                <p className="text-[11px] text-slate-500">
                  {getRoleLabel(userRole)}
                </p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
          >
            <motion.div
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              initial={reducedMotion ? false : { x: "-100%" }}
              animate={{ x: 0 }}
              exit={reducedMotion ? undefined : { x: "-100%" }}
              transition={{ duration: reducedMotion ? 0 : 0.24, ease: "easeOut" }}
              className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl"
            >
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700">
                  <svg
                    className="h-5 w-5 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2.25}
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 4v16m8-8H4"
                    />
                  </svg>
                </div>
                <div className="leading-tight">
                  <span className="block text-sm font-bold text-slate-900">
                    PRMS
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Healthcare Records
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            {renderNavList(false, () => setMobileOpen(false))}

            <div className="border-t border-slate-200 p-4">
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">
                  {initial}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {userEmail}
                  </p>
                  <p className="text-xs text-slate-500">
                    {getRoleLabel(userRole)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={isLoggingOut}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                {isLoggingOut ? "Signing out..." : "Sign out"}
              </button>
            </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 lg:hidden"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <span>PRMS</span>
                <span aria-hidden="true">/</span>
                <span>{pageMeta.section}</span>
              </div>
              <p className="truncate text-sm font-semibold text-slate-900 sm:text-base">
                {pageMeta.title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge
              variant={ROLE_BADGE_VARIANT[userRole] ?? "neutral"}
              dot
              className="hidden sm:inline-flex"
            >
              {getRoleLabel(userRole)}
            </Badge>

            <Dropdown
              menuLabel="User account menu"
              trigger={(isOpen) => (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-700">
                    {initial}
                  </div>
                  <div className="hidden text-left md:block">
                    <p className="max-w-[150px] truncate text-xs font-medium text-slate-900">
                      {userEmail}
                    </p>
                  </div>
                  <svg
                    className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                      clipRule="evenodd"
                    />
                  </svg>
                </div>
              )}
            >
              {(close) => (
                <div>
                  <div className="border-b border-slate-100 px-4 py-2.5">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {userEmail}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Signed in as {getRoleLabel(userRole)}
                    </p>
                  </div>
                  <div className="py-1">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isLoggingOut}
                      onClick={() => {
                        close();
                        handleSignOut();
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                        />
                      </svg>
                      <span>{isLoggingOut ? "Signing out..." : "Sign out"}</span>
                    </button>
                  </div>
                </div>
              )}
            </Dropdown>
          </div>
        </header>

        {demoMode && <DemoWarningBanner />}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div ref={contentRef} className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
    </DashboardRoleContext.Provider>
  );
}
