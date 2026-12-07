/**
 * app/dashboard/patients/[patientId]/page.tsx
 *
 * Patient Detail page — Client Component.
 * Displays structured demographics, contact details, record metadata,
 * edit navigation, and modal-confirmed deletion.
 */

"use client";

import { useContext, useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { DetailSkeleton } from "@/components/ui/Skeleton";
import DeletePatientButton from "@/components/ui/DeletePatientButton";
import { PatientDetailResponse } from "@/types/patientDetail";
import ClinicalEncountersPanel from "@/components/clinical/ClinicalEncountersPanel";
import { DashboardRoleContext } from "@/components/layout/DashboardRoleContext";
import { UserRole } from "@/types";

const GENDER_BADGE_VARIANT: Record<string, "primary" | "teal" | "neutral"> = {
  Male: "primary",
  Female: "teal",
  Other: "neutral",
};

function computeAgeLabel(dateOfBirth: string | Date): string {
  const dob = new Date(dateOfBirth);
  if (isNaN(dob.getTime())) return "";

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 0 ? `${age} yrs` : "";
}

export default function PatientDetailPage() {
  const params = useParams<{ patientId: string }>();
  const router = useRouter();
  const userRole = useContext(DashboardRoleContext);

  const [patient, setPatient] = useState<PatientDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [wasUpdated, setWasUpdated] = useState<boolean>(false);

  async function loadPatient(): Promise<void> {
    setIsLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/patients/${params.patientId}`);
      const data = await response.json();

      if (!response.ok) {
        setError(data.message ?? "Unable to load patient record.");
        setPatient(null);
        return;
      }

      setPatient(data.data.patient);
    } catch {
      setError(
        "Unable to connect. Please check your connection and try again."
      );
      setPatient(null);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function fetchInitial() {
      try {
        const response = await fetch(`/api/patients/${params.patientId}`);
        const data = await response.json();
        if (!active) return;

        if (!response.ok) {
          setError(data.message ?? "Unable to load patient record.");
          setPatient(null);
          return;
        }

        setPatient(data.data.patient);
        if (
          typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).get("updated") === "1"
        ) {
          setWasUpdated(true);
        }
      } catch {
        if (!active) return;
        setError(
          "Unable to connect. Please check your connection and try again."
        );
        setPatient(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    fetchInitial();
    return () => {
      active = false;
    };
  }, [params.patientId]);

  return (
    <div className="animate-fade-in-up mx-auto max-w-4xl space-y-6">
      {/* Top Breadcrumb / Back Navigation */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => router.push("/dashboard/patients")}
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
          Back to Patient Search
        </button>
      </div>

      {wasUpdated && (
        <Alert variant="success" title="Patient record updated">
          Your changes have been saved to the patient registry.
        </Alert>
      )}

      {isLoading && <DetailSkeleton />}

      {!isLoading && error && (
        <div className="space-y-4">
          <Alert variant="error" title="Unable to load record">
            {error}
          </Alert>
          <div className="flex gap-3">
            <Button variant="outline" onClick={loadPatient}>
              Retry
            </Button>
            <Button
              variant="secondary"
              onClick={() => router.push("/dashboard/patients")}
            >
              Return to Search
            </Button>
          </div>
        </div>
      )}

      {!isLoading && !error && patient && (
        <div className="space-y-6">
          {/* Patient Identity Banner */}
          <Card>
            <CardContent className="flex flex-col justify-between gap-5 p-6 sm:flex-row sm:items-center">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-blue-100 text-lg font-semibold text-blue-700">
                  {patient.firstName.charAt(0)}
                  {patient.lastName.charAt(0)}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                      {patient.firstName} {patient.lastName}
                    </h1>
                    <Badge
                      variant={
                        GENDER_BADGE_VARIANT[patient.gender] ?? "neutral"
                      }
                    >
                      {patient.gender}
                    </Badge>
                    <Badge variant={patient.status === "Inactive" ? "warning" : "success"} dot>
                      {patient.status ?? "Active"}
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono font-medium text-slate-700">
                      {patient.patientId}
                    </span>
                    {computeAgeLabel(patient.dateOfBirth) && (
                      <span>{computeAgeLabel(patient.dateOfBirth)}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/dashboard/patients/${patient.patientId}/edit`}
                  className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  Edit Patient
                </Link>
                <DeletePatientButton
                  patientId={patient.patientId}
                  patientName={`${patient.firstName} ${patient.lastName}`}
                />
              </div>
            </CardContent>
          </Card>

          {/* Structured Information Cards */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Demographics</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    First Name
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {patient.firstName}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Last Name
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {patient.lastName}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Date of Birth
                  </p>
                  <p className="mt-1 text-sm text-slate-900">
                    {new Date(patient.dateOfBirth).toLocaleDateString()}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Gender
                  </p>
                  <p className="mt-1 text-sm text-slate-900">{patient.gender}</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Contact &amp; Address</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Phone Number
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {patient.phoneNumber}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Residential Address
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-900">
                    {patient.address}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Email Address
                  </p>
                  <p className="mt-1 break-words text-sm text-slate-900">
                    {patient.email || "Not provided"}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Emergency Contact</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Name
                  </p>
                  <p className="mt-1 text-sm text-slate-900">
                    {patient.emergencyContactName || "Not provided"}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Phone Number
                  </p>
                  <p className="mt-1 text-sm text-slate-900">
                    {patient.emergencyContactPhone || "Not provided"}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Relationship
                  </p>
                  <p className="mt-1 text-sm text-slate-900">
                    {patient.emergencyContactRelationship || "Not provided"}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          {userRole && userRole !== UserRole.RECEPTIONIST && (
            <ClinicalEncountersPanel
              patientId={patient.patientId}
              role={userRole}
            />
          )}

          {/* Audit Metadata */}
          <Card>
            <CardContent className="grid grid-cols-1 gap-4 bg-slate-50/70 px-6 py-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Record Created
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {new Date(patient.createdAt).toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Last Updated
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  {new Date(patient.updatedAt).toLocaleString()}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
