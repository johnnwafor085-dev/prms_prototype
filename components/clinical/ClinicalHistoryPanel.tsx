"use client";

import { useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import {
  AmendmentsSection,
  ClinicalRecordMutation,
  ConsultationNotesSection,
  DiagnosesSection,
  PrescriptionsSection,
  TreatmentPlansSection,
} from "@/components/clinical/ClinicalRecordSections";
import {
  ClinicalHistoryResponse,
  ClinicalEncounterStatus,
} from "@/types/clinicalEncounter";

interface HistoryApiResponse {
  success: boolean;
  message: string;
  data?: { history: ClinicalHistoryResponse };
}

const STATUS_VARIANT: Record<
  ClinicalEncounterStatus,
  "neutral" | "primary" | "success" | "warning"
> = {
  Draft: "neutral",
  "In Progress": "primary",
  Completed: "success",
  Cancelled: "warning",
};

const READ_ONLY_MUTATION: ClinicalRecordMutation = async () => false;

export default function ClinicalHistoryPanel({
  patientId,
}: {
  patientId: string;
}) {
  const [history, setHistory] = useState<ClinicalHistoryResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadHistory(): Promise<void> {
      setIsLoading(true);
      try {
        const response = await fetch(
          `/api/patients/${encodeURIComponent(patientId)}/clinical-history`,
          { cache: "no-store" }
        );
        const payload = (await response.json()) as HistoryApiResponse;
        if (!active) return;
        if (!response.ok || !payload.success || !payload.data) {
          setHistory(null);
          setError(payload.message || "Unable to load clinical history.");
          return;
        }
        setHistory(payload.data.history);
        setError("");
      } catch {
        if (!active) return;
        setHistory(null);
        setError("Unable to connect. Please try again.");
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadHistory();
    return () => {
      active = false;
    };
  }, [patientId, reloadVersion]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Clinical History</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="error" title="Clinical history unavailable">
            {error}
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => setReloadVersion((value) => value + 1)}
            >
              Reload
            </button>
          </Alert>
        )}
        {isLoading ? (
          <p role="status" className="text-sm text-slate-500">
            Loading clinical history...
          </p>
        ) : history?.encounters.length === 0 && !error ? (
          <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
            No clinical history is available for this patient.
          </p>
        ) : (
          <ol className="space-y-3">
            {history?.encounters.map((encounter) => (
              <li
                key={encounter.encounterId}
                className="rounded-lg border border-slate-200"
              >
                <details className="group">
                  <summary className="flex cursor-pointer flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center">
                    <span className="font-medium text-slate-900">
                      {new Date(`${encounter.encounterDate}T00:00:00`).toLocaleDateString()}
                      {" · "}
                      {encounter.attendingDoctorName}
                    </span>
                    <Badge variant={STATUS_VARIANT[encounter.status]}>
                      {encounter.status}
                    </Badge>
                  </summary>
                  <div className="space-y-5 border-t border-slate-100 p-4">
                    <p className="text-xs text-slate-500">
                      Encounter created {new Date(encounter.createdAt).toLocaleString()}
                    </p>
                    <DiagnosesSection
                      record={encounter}
                      canWrite={false}
                      canAmend={false}
                      isSaving={false}
                      mutate={READ_ONLY_MUTATION}
                    />
                    <ConsultationNotesSection
                      record={encounter}
                      canWrite={false}
                      canAmend={false}
                      isSaving={false}
                      mutate={READ_ONLY_MUTATION}
                    />
                    <TreatmentPlansSection
                      record={encounter}
                      canWrite={false}
                      canAmend={false}
                      isSaving={false}
                      mutate={READ_ONLY_MUTATION}
                    />
                    <PrescriptionsSection
                      record={encounter}
                      canWrite={false}
                      canAmend={false}
                      isSaving={false}
                      mutate={READ_ONLY_MUTATION}
                    />
                    <AmendmentsSection
                      amendments={encounter.amendments}
                      encounterId={encounter.encounterId}
                    />
                  </div>
                </details>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
