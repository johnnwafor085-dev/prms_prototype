/**
 * app/dashboard/patients/[patientId]/edit/page.tsx
 *
 * Patient edit page — Client Component.
 * Fetches the patient record, displays a loading skeleton or error,
 * and mounts PatientUpdateForm with success navigation.
 */

"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import PatientUpdateForm from "@/components/forms/PatientUpdateForm";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { DetailSkeleton } from "@/components/ui/Skeleton";
import { PatientDetailResponse } from "@/types/patientDetail";

export default function PatientEditPage() {
  const params = useParams<{ patientId: string }>();
  const router = useRouter();

  const [patient, setPatient] = useState<PatientDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");

  async function retryLoad(): Promise<void> {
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

  function handleUpdateSuccess(): void {
    router.push(`/dashboard/patients/${params.patientId}?updated=1`);
  }

  return (
    <div className="animate-fade-in-up mx-auto max-w-3xl space-y-6">
      <button
        type="button"
        onClick={() => router.push(`/dashboard/patients/${params.patientId}`)}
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
        Back to Patient Record
      </button>

      {isLoading && <DetailSkeleton />}

      {!isLoading && error && (
        <div className="space-y-4">
          <Alert variant="error" title="Unable to load patient">
            {error}
          </Alert>
          <Button variant="outline" onClick={retryLoad}>
            Retry
          </Button>
        </div>
      )}

      {!isLoading && !error && patient && (
        <Card>
          <CardHeader className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <CardTitle>
                Edit Patient — {patient.firstName} {patient.lastName}
              </CardTitle>
              <CardDescription>
                Update patient demographics or contact details below.
              </CardDescription>
            </div>
            <Badge variant="neutral">
              <span className="font-mono">{patient.patientId}</span>
            </Badge>
          </CardHeader>
          <CardContent>
            <PatientUpdateForm patient={patient} onSuccess={handleUpdateSuccess} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
