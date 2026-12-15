/**
 * app/(auth)/login/page.tsx
 *
 * Login page — React Server Component.
 * Presents a modern clinical SaaS authentication experience while
 * keeping all authentication logic inside LoginForm and authService.
 */

import type { Metadata } from "next";
import LoginForm from "@/components/forms/LoginForm";
import DemoRoleLogin from "@/components/forms/DemoRoleLogin";
import DemoWarningBanner from "@/components/layout/DemoWarningBanner";
import { isDemoMode } from "@/lib/demoMode";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign In — PRMS",
  description: "Sign in to access the Patient Record Management System.",
};

const CLINICAL_CAPABILITIES = [
  {
    title: "Role-Based Access Control",
    description:
      "Tailored clinical and administrative workflows for Administrators, Doctors, and Receptionists.",
  },
  {
    title: "Structured Patient Records",
    description:
      "Fast lookup by Patient ID or name with validated registration, profile updates, and audit timestamps.",
  },
  {
    title: "Administrative Reporting",
    description:
      "Complete patient registry reporting with secure session management.",
  },
];

export default function LoginPage() {
  const demoMode = isDemoMode();
  return (
    <>
    {demoMode && <DemoWarningBanner />}
    <main className="grid min-h-screen bg-slate-50 lg:grid-cols-12">
      {/* Left Brand & Context Panel (Desktop) */}
      <section
        aria-label="System overview"
        className="relative hidden flex-col justify-between bg-slate-900 px-12 py-12 text-white lg:col-span-5 lg:flex xl:px-16"
      >
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 shadow-sm">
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
            <div>
              <p className="text-base font-semibold tracking-tight text-white">
                PRMS
              </p>
              <p className="text-xs text-slate-400">
                Patient Record Management System
              </p>
            </div>
          </div>

          <div className="mt-14 max-w-md">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-xs font-medium text-teal-300">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
              Clinical Operations Portal
            </span>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
              Reliable patient record management for modern care teams.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Centralise patient registration, record retrieval, and
              administrative reporting in a secure, role-aware workspace.
            </p>
          </div>

          <ul className="mt-10 max-w-md space-y-5">
            {CLINICAL_CAPABILITIES.map((item) => (
              <li key={item.title} className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-600/20 text-blue-400">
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
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-medium text-white">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-slate-800 pt-6">
          <p className="text-xs text-slate-400">
            Prototype environment using synthetic patient records for evaluation
            and demonstration. No real clinical or production patient data is
            stored.
          </p>
        </div>
      </section>

      {/* Right Authentication Form Panel */}
      <section className="flex flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-8 lg:col-span-7 lg:px-12">
        <div className="animate-fade-in-up w-full max-w-md">
          {/* Mobile / Tablet Compact Brand Header */}
          <div className="mb-8 text-center lg:hidden">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700 shadow-sm">
              <svg
                className="h-6 w-6 text-white"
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
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Patient Record Management System
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Clinical Operations Portal
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
            <div className="mb-7">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">
                Sign in to your account
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Enter your authorised staff credentials to continue.
              </p>
            </div>

            <LoginForm />
            {demoMode && <DemoRoleLogin />}
          </div>

          <p className="mt-6 text-center text-xs text-slate-500">
            Protected by HttpOnly JWT session authentication. Synthetic
            prototype data only.
          </p>
        </div>
      </section>
    </main>
    </>
  );
}
