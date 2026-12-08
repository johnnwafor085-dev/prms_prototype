/**
 * app/dashboard/page.tsx
 *
 * Dashboard home page — React Server Component.
 * Displays real-time patient summary metrics, recent patient
 * registrations, demographic breakdown, and role-filtered
 * quick-access actions without altering existing APIs or schemas.
 */

import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { verifyToken } from "@/lib/jwt";
import { getPatientReport } from "@/services/patientSearchService";
import { UserRole } from "@/types";
import { PatientReportItem } from "@/types/patientReport";
import { AUTH_COOKIE_NAME } from "@/utils/constants";
import Badge from "@/components/ui/Badge";
import { getCurrentUser } from "@/lib/currentUser";
import { redirect } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard — PRMS",
  description: "Patient Record Management System clinical overview.",
};

interface QuickLink {
  label: string;
  description: string;
  href: string;
  roles: UserRole[];
  accentClass: string;
  icon: string;
}

const ROLE_GREETINGS: Record<UserRole, string> = {
  [UserRole.ADMIN]: "Welcome back, Administrator",
  [UserRole.DOCTOR]: "Good day, Doctor",
  [UserRole.RECEPTIONIST]: "Welcome back, Receptionist",
  [UserRole.PHARMACIST]: "Welcome back, Pharmacist",
  [UserRole.LABORATORY_TECHNICIAN]: "Welcome to the Laboratory",
  [UserRole.BILLING_CLERK]: "Welcome back, Billing Clerk",
};

const ROLE_SUBTITLES: Record<UserRole, string> = {
  [UserRole.ADMIN]:
    "Monitor registry volume, recent registrations, and administrative reports.",
  [UserRole.DOCTOR]:
    "Access patient records quickly and review recent clinic registrations.",
  [UserRole.RECEPTIONIST]:
    "Register new patients and locate existing records at intake.",
  [UserRole.PHARMACIST]:
    "Manage the medicine catalogue, stock, and completed prescriptions.",
  [UserRole.LABORATORY_TECHNICIAN]:
    "Manage laboratory tests, samples, and recorded results.",
  [UserRole.BILLING_CLERK]:
    "Manage service charges, invoices, payments, and financial reports.",
};

const QUICK_LINKS: QuickLink[] = [
  {
    label: "Search Patient Records",
    description: "Look up any patient by Patient ID, first name, or last name.",
    href: "/dashboard/patients",
    roles: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.RECEPTIONIST],
    accentClass: "bg-blue-50 text-blue-700 group-hover:bg-blue-700 group-hover:text-white",
    icon: "M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z",
  },
  {
    label: "Register New Patient",
    description: "Create a validated patient profile with an auto-generated ID.",
    href: "/dashboard/patients/register",
    roles: [UserRole.ADMIN, UserRole.RECEPTIONIST],
    accentClass: "bg-teal-50 text-teal-700 group-hover:bg-teal-700 group-hover:text-white",
    icon: "M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z",
  },
  {
    label: "Administrative Patient Report",
    description: "Review, filter, and export the complete patient directory.",
    href: "/dashboard/reports/patients",
    roles: [UserRole.ADMIN],
    accentClass: "bg-slate-100 text-slate-700 group-hover:bg-slate-800 group-hover:text-white",
    icon: "M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
  },
  {
    label: "Hospital Administration",
    description: "Manage staff profiles, accounts, departments, and hospital settings.",
    href: "/dashboard/administration",
    roles: [UserRole.ADMIN],
    accentClass: "bg-slate-100 text-slate-700 group-hover:bg-slate-800 group-hover:text-white",
    icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
  },
  {
    label: "Pharmacy Management",
    description: "Review completed prescriptions and manage medicine inventory.",
    href: "/dashboard/pharmacy",
    roles: [UserRole.ADMIN, UserRole.PHARMACIST],
    accentClass: "bg-teal-50 text-teal-700 group-hover:bg-teal-700 group-hover:text-white",
    icon: "M4 7h16M4 12h16M4 17h16",
  },
  {
    label: "Laboratory Management",
    description: "Create test requests, track samples, and record laboratory results.",
    href: "/dashboard/laboratory",
    roles: [UserRole.ADMIN, UserRole.DOCTOR, UserRole.LABORATORY_TECHNICIAN],
    accentClass: "bg-blue-50 text-blue-700 group-hover:bg-blue-700 group-hover:text-white",
    icon: "M9 3h6m-5 0v7.5L5.5 18a2 2 0 001.8 3h9.4a2 2 0 001.8-3L14 10.5V3",
  },
];

const GENDER_BADGE_VARIANT: Record<string, "primary" | "teal" | "neutral"> = {
  Male: "primary",
  Female: "teal",
  Other: "neutral",
};

function getQuickLinks(role: UserRole): QuickLink[] {
  return QUICK_LINKS.filter(
    (link) => link.roles.length === 0 || link.roles.includes(role)
  );
}

interface DashboardMetrics {
  dbConnected: boolean;
  totalPatients: number;
  registeredToday: number;
  registeredThisWeek: number;
  recentPatients: PatientReportItem[];
  genderBreakdown: { label: string; count: number; percentage: number; barClass: string }[];
}

async function loadDashboardMetrics(): Promise<DashboardMetrics> {
  try {
    const { patients } = await getPatientReport();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sevenDaysAgo = new Date(startOfToday);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const registeredToday = patients.filter(
      (p) => new Date(p.createdAt) >= startOfToday
    ).length;

    const registeredThisWeek = patients.filter(
      (p) => new Date(p.createdAt) >= sevenDaysAgo
    ).length;

    const recentPatients = [...patients]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .slice(0, 5);

    const total = patients.length;
    const countByGender = (gender: string) =>
      patients.filter((p) => p.gender === gender).length;

    const categories = [
      { label: "Female", count: countByGender("Female"), barClass: "bg-teal-600" },
      { label: "Male", count: countByGender("Male"), barClass: "bg-blue-600" },
      { label: "Other", count: countByGender("Other"), barClass: "bg-slate-500" },
    ];

    const genderBreakdown = categories.map((cat) => ({
      ...cat,
      percentage: total > 0 ? Math.round((cat.count / total) * 100) : 0,
    }));

    return {
      dbConnected: true,
      totalPatients: total,
      registeredToday,
      registeredThisWeek,
      recentPatients,
      genderBreakdown,
    };
  } catch {
    return {
      dbConnected: false,
      totalPatients: 0,
      registeredToday: 0,
      registeredThisWeek: 0,
      recentPatients: [],
      genderBreakdown: [
        { label: "Female", count: 0, percentage: 0, barClass: "bg-teal-600" },
        { label: "Male", count: 0, percentage: 0, barClass: "bg-blue-600" },
        { label: "Other", count: 0, percentage: 0, barClass: "bg-slate-500" },
      ],
    };
  }
}

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value ?? "";
  const tokenResult = await verifyToken(token);
  if (!tokenResult.valid) redirect("/login");
  const currentUser = await getCurrentUser(tokenResult.payload.userId);
  if (!currentUser) redirect("/login");
  const userRole = currentUser.role;
  const canViewRegistry = [
    UserRole.ADMIN,
    UserRole.DOCTOR,
    UserRole.RECEPTIONIST,
  ].includes(userRole);

  const metrics = canViewRegistry
    ? await loadDashboardMetrics()
    : {
        dbConnected: false,
        totalPatients: 0,
        registeredToday: 0,
        registeredThisWeek: 0,
        recentPatients: [],
        genderBreakdown: [],
      };
  const visibleQuickLinks = getQuickLinks(userRole);

  const statCards = [
    {
      label: "Total Patients",
      value: metrics.dbConnected ? metrics.totalPatients.toLocaleString() : "—",
      meta: metrics.dbConnected
        ? "Active records in registry"
        : "Database connection unavailable",
      iconBg: "bg-blue-50 text-blue-700",
      icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
    },
    {
      label: "Registered Today",
      value: metrics.dbConnected ? metrics.registeredToday.toLocaleString() : "—",
      meta: "New intakes since midnight",
      iconBg: "bg-teal-50 text-teal-700",
      icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
    },
    {
      label: "Last 7 Days",
      value: metrics.dbConnected ? metrics.registeredThisWeek.toLocaleString() : "—",
      meta: "Rolling 7-day registrations",
      iconBg: "bg-slate-100 text-slate-700",
      icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
    },
    {
      label: "Registry Service",
      value: metrics.dbConnected ? "Operational" : "Offline",
      meta: metrics.dbConnected
        ? "MongoDB connected & synced"
        : "Unable to reach database",
      iconBg: metrics.dbConnected
        ? "bg-green-50 text-green-700"
        : "bg-amber-50 text-amber-700",
      icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
    },
  ];

  return (
    <div className="animate-fade-in-up space-y-8">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {ROLE_GREETINGS[userRole] ?? "Welcome"}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {ROLE_SUBTITLES[userRole]}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canViewRegistry && <Link
            href="/dashboard/patients"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Find Patient
          </Link>}
          {(userRole === UserRole.ADMIN || userRole === UserRole.RECEPTIONIST) && (
            <Link
              href="/dashboard/patients/register"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              Register Patient
            </Link>
          )}
        </div>
      </div>

      {/* Summary KPI Cards */}
      {canViewRegistry && <section aria-labelledby="stats-heading">
        <h2
          id="stats-heading"
          className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500"
        >
          Registry Overview
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {statCards.map((card) => (
            <Card key={card.label} className="transition-shadow duration-150 hover:shadow-sm">
              <CardContent className="flex items-start justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    {card.label}
                  </p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                    {card.value}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{card.meta}</p>
                </div>
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}
                >
                  <svg
                    className="h-5 w-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d={card.icon}
                    />
                  </svg>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>}

      {/* Main Grid: Recent Registrations + Demographics */}
      {canViewRegistry && <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle>Recent Patient Registrations</CardTitle>
              <CardDescription>
                Latest records added to the system.
              </CardDescription>
            </div>
            <Link
              href="/dashboard/patients"
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline"
            >
              Search all
            </Link>
          </CardHeader>

          {metrics.recentPatients.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {metrics.recentPatients.map((patient) => (
                <Link
                  key={patient.patientId}
                  href={`/dashboard/patients/${patient.patientId}`}
                  className="flex items-center justify-between gap-4 px-6 py-3.5 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-700">
                      {patient.firstName.charAt(0)}
                      {patient.lastName.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {patient.firstName} {patient.lastName}
                      </p>
                      <p className="font-mono text-xs text-slate-500">
                        {patient.patientId}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <Badge
                      variant={GENDER_BADGE_VARIANT[patient.gender] ?? "neutral"}
                    >
                      {patient.gender}
                    </Badge>
                    <span className="hidden text-xs text-slate-500 sm:inline">
                      {new Date(patient.createdAt).toLocaleDateString()}
                    </span>
                    <svg
                      className="h-4 w-4 text-slate-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 5l7 7-7 7"
                      />
                    </svg>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <CardContent className="py-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                {metrics.dbConnected
                  ? "No patients registered yet"
                  : "Unable to load recent registrations"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {metrics.dbConnected
                  ? "Registered patients will appear here once intake begins."
                  : "Check your database connection and refresh the page."}
              </p>
            </CardContent>
          )}
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Demographic Breakdown</CardTitle>
            <CardDescription>
              Registered patients by recorded gender.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {metrics.genderBreakdown.map((item) => (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    {item.label}
                  </span>
                  <span className="tabular-nums text-slate-500">
                    {item.count} ({item.percentage}%)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
              </div>
            ))}

            <div className="border-t border-slate-100 pt-4">
              <p className="text-xs leading-relaxed text-slate-500">
                Data reflects live records currently stored in the PRMS patient
                registry.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>}

      {/* Quick Actions */}
      <section aria-labelledby="quicklinks-heading">
        <h2
          id="quicklinks-heading"
          className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500"
        >
          Quick Access
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleQuickLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="group flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition-all duration-150 hover:border-blue-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <div
                className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 ${link.accentClass}`}
              >
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d={link.icon}
                  />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 group-hover:text-blue-700">
                  {link.label}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  {link.description}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
