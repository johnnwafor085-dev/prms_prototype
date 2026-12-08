"use client";

import { useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import {
  AmendmentsSection,
  ClinicalRecordMutation,
  ConsultationNotesSection,
  DiagnosesSection,
  PrescriptionsSection,
  TreatmentPlansSection,
} from "@/components/clinical/ClinicalRecordSections";
import { ClinicalRecordResponse } from "@/types/clinicalEncounter";
import { UserRole } from "@/types";

interface ClinicalRecordPanelProps {
  encounterId: string;
  status: ClinicalRecordResponse["status"];
  role: UserRole;
  onChanged(): void;
}

interface RecordApiResponse {
  success: boolean;
  message: string;
  errors?: Record<string, string[]>;
  data?: { record: ClinicalRecordResponse };
}

function formatFieldErrors(errors?: Record<string, string[]>): string {
  if (!errors) return "";
  return Object.entries(errors)
    .map(([field, messages]) => `${field}: ${messages.join(" ")}`)
    .join(" ");
}

export default function ClinicalRecordPanel({
  encounterId,
  status,
  role,
  onChanged,
}: ClinicalRecordPanelProps) {
  const [record, setRecord] = useState<ClinicalRecordResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const canWrite =
    role === UserRole.DOCTOR && (status === "Draft" || status === "In Progress");
  const canAmend = role === UserRole.DOCTOR && status === "Completed";

  useEffect(() => {
    let active = true;

    async function loadRecord(): Promise<void> {
      setIsLoading(true);
      try {
        const response = await fetch(
          `/api/clinical-encounters/${encounterId}/clinical-record`,
          { cache: "no-store" }
        );
        const payload = (await response.json()) as RecordApiResponse;
        if (!active) return;
        if (!response.ok || !payload.success || !payload.data) {
          setError(payload.message || "Unable to load the clinical record.");
          setRecord(null);
          return;
        }
        setError("");
        setRecord(payload.data.record);
      } catch {
        if (!active) return;
        setError("Unable to connect. Please try again.");
        setRecord(null);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadRecord();
    return () => {
      active = false;
    };
  }, [encounterId, reloadVersion]);

  const mutate: ClinicalRecordMutation = async (path, method, body) => {
    if (!record) return false;
    setIsSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/clinical-encounters/${encounterId}/${path}`,
        {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, expectedRevision: record.revision }),
        }
      );
      const payload = (await response.json()) as RecordApiResponse;
      if (!response.ok || !payload.success || !payload.data) {
        setError(
          response.status === 409
            ? "This encounter changed. Reload the clinical record before retrying."
            : formatFieldErrors(payload.errors) ||
                payload.message ||
                "Unable to save the clinical record."
        );
        return false;
      }
      setRecord(payload.data.record);
      onChanged();
      return true;
    } catch {
      setError("Unable to connect. Please try again.");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <p role="status" className="mt-4 text-sm text-slate-500">
        Loading clinical record...
      </p>
    );
  }

  return (
    <section
      className="mt-4 border-t border-slate-100 pt-4"
      aria-label="Clinical record"
    >
      {error && (
        <Alert variant="error" title="Clinical record unavailable">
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
      {!record && !error && (
        <p className="text-sm text-slate-500">No clinical record is available.</p>
      )}
      {record && (
        <div className="space-y-5">
          <p className="text-xs text-slate-500">Record revision {record.revision}</p>
          <DiagnosesSection
            record={record}
            canWrite={canWrite}
            canAmend={canAmend}
            isSaving={isSaving}
            mutate={mutate}
          />
          <ConsultationNotesSection
            record={record}
            canWrite={canWrite}
            canAmend={canAmend}
            isSaving={isSaving}
            mutate={mutate}
          />
          <TreatmentPlansSection
            record={record}
            canWrite={canWrite}
            canAmend={canAmend}
            isSaving={isSaving}
            mutate={mutate}
          />
          <PrescriptionsSection
            record={record}
            canWrite={canWrite}
            canAmend={canAmend}
            isSaving={isSaving}
            mutate={mutate}
          />
          <AmendmentsSection
            amendments={record.amendments}
            encounterId={encounterId}
          />
        </div>
      )}
    </section>
  );
}
