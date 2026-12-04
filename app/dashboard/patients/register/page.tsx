/**
 * app/dashboard/patients/register/page.tsx
 *
 * Patient registration page — React Server Component.
 */

import type { Metadata } from "next";
import Link from "next/link";
import PatientRegistrationForm from "@/components/forms/PatientRegistrationForm";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";

export const metadata: Metadata = {
  title: "Register Patient — PRMS",
  description: "Register a new patient record in the system.",
};

export default function PatientRegistrationPage() {
  return (
    <div className="animate-fade-in-up mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Register Patient
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Enter patient demographics and contact details. A unique Patient ID
            is generated automatically upon submission.
          </p>
        </div>
        <Link
          href="/dashboard/patients"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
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
              d="M10 19l-7-7m0 0l7-7m-7 7h18"
            />
          </svg>
          Patient Search
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New Patient Intake Form</CardTitle>
          <CardDescription>
            Verify patient details carefully before creating the record.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PatientRegistrationForm />
        </CardContent>
      </Card>
    </div>
  );
}
