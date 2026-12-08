"use client";

import { FormEvent, useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ClinicalEncounterResponse } from "@/types/clinicalEncounter";
import { UserRole } from "@/types";
import ClinicalRecordPanel from "@/components/clinical/ClinicalRecordPanel";
import ClinicalHistoryPanel from "@/components/clinical/ClinicalHistoryPanel";

interface ClinicalEncountersPanelProps {
  patientId: string;
  role: UserRole;
}

interface EncounterListResponse {
  success: boolean;
  message: string;
  data?: { encounters: ClinicalEncounterResponse[] };
}

interface EncounterResponse {
  success: boolean;
  message: string;
}

const STATUS_VARIANT: Record<
  ClinicalEncounterResponse["status"],
  "neutral" | "primary" | "success" | "warning"
> = {
  Draft: "neutral",
  "In Progress": "primary",
  Completed: "success",
  Cancelled: "warning",
};

function encounterDateValue(value: string): string {
  return value.slice(0, 10);
}

function formatEncounterDate(value: string): string {
  const [year, month, day] = encounterDateValue(value).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString();
}

export default function ClinicalEncountersPanel({
  patientId,
  role,
}: ClinicalEncountersPanelProps) {
  const [encounters, setEncounters] = useState<ClinicalEncounterResponse[]>([]);
  const [encounterDate, setEncounterDate] = useState("");
  const [dateEdits, setDateEdits] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [pendingEncounterId, setPendingEncounterId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(() => {
    let active = true;

    async function fetchEncounters(): Promise<void> {
      try {
        const query = new URLSearchParams({ patientId });
        const response = await fetch(
          `/api/clinical-encounters?${query.toString()}`,
          { cache: "no-store" }
        );
        const payload = (await response.json()) as EncounterListResponse;
        if (!active) return;
        setError("");
        if (!response.ok || !payload.success || !payload.data) {
          setError(payload.message || "Unable to load clinical encounters.");
          setEncounters([]);
          return;
        }
        setEncounters(payload.data.encounters);
      } catch {
        if (!active) return;
        setError("Unable to connect. Please try again.");
        setEncounters([]);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void fetchEncounters();
    return () => {
      active = false;
    };
  }, [patientId, refreshVersion]);

  async function submitUpdate(
    encounterId: string,
    update: { status?: ClinicalEncounterResponse["status"]; encounterDate?: string }
  ): Promise<void> {
    const encounter = encounters.find((item) => item.encounterId === encounterId);
    if (!encounter) {
      setError("Encounter is no longer available. Reload the patient record.");
      return;
    }
    setPendingEncounterId(encounterId);
    setError("");
    try {
      const response = await fetch(`/api/clinical-encounters/${encounterId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...update,
          expectedRevision: encounter.revision,
        }),
      });
      const payload = (await response.json()) as EncounterResponse;
      if (!response.ok || !payload.success) {
        setError(
          response.status === 409
            ? "This encounter changed. Reload the patient record and retry."
            : payload.message || "Unable to update the encounter."
        );
        return;
      }
      setIsLoading(true);
      setRefreshVersion((current) => current + 1);
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setPendingEncounterId(null);
    }
  }

  async function createEncounter(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setIsCreating(true);
    setError("");
    try {
      const response = await fetch("/api/clinical-encounters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, encounterDate }),
      });
      const payload = (await response.json()) as EncounterResponse;
      if (!response.ok || !payload.success) {
        setError(payload.message || "Unable to create the encounter.");
        return;
      }
      setEncounterDate("");
      setIsLoading(true);
      setRefreshVersion((current) => current + 1);
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setIsCreating(false);
    }
  }

  const canManage = role === UserRole.DOCTOR;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Clinical Encounters</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {error && (
          <Alert variant="error" title="Clinical encounters unavailable">
            {error}
          </Alert>
        )}

        {canManage && (
          <form
            onSubmit={createEncounter}
            className="flex flex-col gap-3 rounded-lg bg-slate-50 p-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <label
                htmlFor="new-encounter-date"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Encounter date
              </label>
              <input
                id="new-encounter-date"
                type="date"
                required
                value={encounterDate}
                onChange={(event) => setEncounterDate(event.target.value)}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              />
            </div>
            <Button type="submit" isLoading={isCreating}>
              Create Draft
            </Button>
          </form>
        )}

        {isLoading ? (
          <p role="status" className="text-sm text-slate-500">
            Loading clinical encounters...
          </p>
        ) : encounters.length === 0 && !error ? (
          <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
            No clinical encounters have been recorded.
          </p>
        ) : (
          <ul className="space-y-3">
            {encounters.map((encounter) => {
              const isOpen =
                encounter.status === "Draft" || encounter.status === "In Progress";
              const isPending = pendingEncounterId === encounter.encounterId;
              const editedDate =
                dateEdits[encounter.encounterId] ??
                encounterDateValue(encounter.encounterDate);

              return (
                <li
                  key={encounter.encounterId}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium text-slate-900">
                          {formatEncounterDate(encounter.encounterDate)}
                        </h3>
                        <Badge variant={STATUS_VARIANT[encounter.status]}>
                          {encounter.status}
                        </Badge>
                      </div>
                      <p className="text-sm text-slate-600">
                        Attending Doctor: {encounter.attendingDoctorName}
                      </p>
                    </div>

                    {canManage && isOpen && (
                      <div className="flex flex-wrap gap-2">
                        {encounter.status === "Draft" && (
                          <Button
                            size="sm"
                            disabled={isPending}
                            onClick={() =>
                              void submitUpdate(encounter.encounterId, {
                                status: "In Progress",
                              })
                            }
                          >
                            Start
                          </Button>
                        )}
                        {encounter.status === "In Progress" && (
                          <Button
                            size="sm"
                            disabled={isPending}
                            onClick={() =>
                              void submitUpdate(encounter.encounterId, {
                                status: "Completed",
                              })
                            }
                          >
                            Complete
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() =>
                            void submitUpdate(encounter.encounterId, {
                              status: "Cancelled",
                            })
                          }
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>

                  {canManage && isOpen && (
                    <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <label
                          htmlFor={`encounter-date-${encounter.encounterId}`}
                          className="mb-1.5 block text-xs font-medium text-slate-600"
                        >
                          Update encounter date
                        </label>
                        <input
                          id={`encounter-date-${encounter.encounterId}`}
                          type="date"
                          required
                          value={editedDate}
                          onChange={(event) =>
                            setDateEdits((current) => ({
                              ...current,
                              [encounter.encounterId]: event.target.value,
                            }))
                          }
                          className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={isPending || editedDate === encounterDateValue(encounter.encounterDate)}
                        onClick={() =>
                          void submitUpdate(encounter.encounterId, {
                            encounterDate: editedDate,
                          })
                        }
                      >
                        Save date
                      </Button>
                    </div>
                  )}

                  <ClinicalRecordPanel
                    encounterId={encounter.encounterId}
                    status={encounter.status}
                    role={role}
                    onChanged={() => {
                      setIsLoading(true);
                      setRefreshVersion((current) => current + 1);
                    }}
                  />
                </li>
              );
            })}
          </ul>
        )}
        <ClinicalHistoryPanel patientId={patientId} />
      </CardContent>
    </Card>
  );
}
