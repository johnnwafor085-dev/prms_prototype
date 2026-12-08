"use client";

import { FormEvent, useCallback, useContext, useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { DashboardRoleContext } from "@/components/layout/DashboardRoleContext";
import { ClinicalEncounterResponse } from "@/types/clinicalEncounter";
import { UserRole } from "@/types";
import {
  LaboratoryRequestResponse,
  LaboratoryTestResponse,
} from "@/types/laboratory";

interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data?: T;
}

const FIELD_CLASS =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200";

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const body = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !body.success || body.data === undefined) {
    throw new Error(body.message || "The request could not be completed.");
  }
  return body.data;
}

export default function LaboratoryConsole() {
  const role = useContext(DashboardRoleContext);
  const isDoctor = role === UserRole.DOCTOR;
  const isTechnician = role === UserRole.LABORATORY_TECHNICIAN;
  const canWrite = isDoctor || isTechnician;
  const [tests, setTests] = useState<LaboratoryTestResponse[]>([]);
  const [requests, setRequests] = useState<LaboratoryRequestResponse[]>([]);
  const [encounters, setEncounters] = useState<ClinicalEncounterResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [testData, requestData] = await Promise.all([
        apiRequest<{ tests: LaboratoryTestResponse[] }>("/api/laboratory/tests"),
        apiRequest<{ requests: LaboratoryRequestResponse[] }>("/api/laboratory/requests"),
      ]);
      setTests(testData.tests);
      setRequests(requestData.requests);
      if (isDoctor) {
        const encounterData = await apiRequest<{ encounters: ClinicalEncounterResponse[] }>("/api/clinical-encounters");
        setEncounters(encounterData.encounters);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load laboratory data.");
    } finally {
      setLoading(false);
    }
  }, [isDoctor]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function submitTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      await apiRequest("/api/laboratory/tests", {
        method: "POST",
        body: JSON.stringify({
          code: form.get("code"),
          name: form.get("name"),
          specimenType: form.get("specimenType"),
          instructions: form.get("instructions"),
        }),
      });
      formElement.reset();
      setNotice("Laboratory test added.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to add laboratory test.");
    } finally {
      setSaving(false);
    }
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const encounterId = String(form.get("encounterId") ?? "");
    const encounter = encounters.find((item) => item.encounterId === encounterId);
    if (!encounter) {
      setError("Select an open encounter you own.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await apiRequest("/api/laboratory/requests", {
        method: "POST",
        body: JSON.stringify({
          encounterId,
          expectedRevision: encounter.revision,
          testId: String(form.get("testId") ?? ""),
          clinicalNote: String(form.get("clinicalNote") ?? ""),
        }),
      });
      formElement.reset();
      setNotice("Laboratory request created.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create laboratory request.");
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(
    request: LaboratoryRequestResponse,
    status: "Sample Collected" | "In Progress" | "Cancelled",
    sampleReference?: string
  ) {
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/laboratory/requests/${request.requestId}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          expectedRevision: request.revision,
          status,
          ...(sampleReference ? { sampleReference } : {}),
        }),
      });
      setNotice(`Request status changed to ${status}.`);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update request status.");
    } finally {
      setSaving(false);
    }
  }

  async function recordResult(event: FormEvent<HTMLFormElement>, request: LaboratoryRequestResponse) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/laboratory/requests/${request.requestId}/results`, {
        method: "POST",
        body: JSON.stringify({
          expectedRevision: request.revision,
          observations: [{
            analyte: form.get("analyte"),
            value: form.get("value"),
            unit: form.get("unit"),
            referenceRange: form.get("referenceRange"),
          }],
          narrative: form.get("narrative"),
        }),
      });
      formElement.reset();
      setNotice("Result recorded and request completed.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to record result.");
    } finally {
      setSaving(false);
    }
  }

  async function amendResult(event: FormEvent<HTMLFormElement>, request: LaboratoryRequestResponse) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/laboratory/requests/${request.requestId}/amendments`, {
        method: "POST",
        body: JSON.stringify({
          expectedRevision: request.revision,
          reason: form.get("reason"),
          observations: [{
            analyte: form.get("analyte"),
            value: form.get("value"),
            unit: form.get("unit"),
            referenceRange: form.get("referenceRange"),
          }],
          narrative: form.get("narrative"),
        }),
      });
      formElement.reset();
      setNotice("Correction appended. The original result remains preserved.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to append result correction.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p role="status" className="text-sm text-slate-600">Loading laboratory data…</p>;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Laboratory Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Laboratory results are recorded observations only. Corrections are appended and do not replace original results.
        </p>
      </header>
      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      <LaboratoryTestCatalog
        tests={tests}
        isTechnician={isTechnician}
        saving={saving}
        onSubmit={submitTest}
      />

      {isDoctor && (
        <LaboratoryRequestForm
          encounters={encounters}
          tests={tests}
          saving={saving}
          onSubmit={submitRequest}
        />
      )}

      <Card>
        <CardHeader><CardTitle>Laboratory Requests and Results</CardTitle></CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <p className="text-sm text-slate-500">No laboratory requests found.</p>
          ) : (
            <div className="space-y-4">
              {requests.map((request) => (
                <RequestCard
                  key={request.requestId}
                  request={request}
                  isTechnician={isTechnician}
                  saving={saving}
                  updateStatus={updateStatus}
                  recordResult={recordResult}
                  amendResult={amendResult}
                />
              ))}
            </div>
          )}
          {!canWrite && requests.length > 0 && (
            <p className="mt-3 text-xs text-slate-500">Read-only oversight view.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function LaboratoryTestCatalog({
  tests,
  isTechnician,
  saving,
  onSubmit,
}: {
  tests: LaboratoryTestResponse[];
  isTechnician: boolean;
  saving: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Laboratory Test Catalogue</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {tests.length === 0 ? (
          <p className="text-sm text-slate-500">No tests are configured.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {tests.map((item) => (
              <li key={item.testId} className="rounded-lg border border-slate-200 p-3">
                <p className="font-medium text-slate-900">{item.name}</p>
                <p className="text-xs text-slate-500">{item.code} · Specimen: {item.specimenType}</p>
                {item.instructions && <p className="mt-1 text-sm text-slate-600">{item.instructions}</p>}
              </li>
            ))}
          </ul>
        )}
        {isTechnician && (
          <form onSubmit={(event) => void onSubmit(event)} className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm font-medium">Test code
              <input name="code" className={FIELD_CLASS} required maxLength={40} />
            </label>
            <label className="text-sm font-medium">Test name
              <input name="name" className={FIELD_CLASS} required maxLength={160} />
            </label>
            <label className="text-sm font-medium">Specimen type
              <input name="specimenType" className={FIELD_CLASS} required maxLength={100} />
            </label>
            <label className="text-sm font-medium">Instructions
              <input name="instructions" className={FIELD_CLASS} maxLength={1_000} />
            </label>
            <div className="sm:col-span-2 lg:col-span-4"><Button type="submit" size="sm" isLoading={saving}>Add laboratory test</Button></div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function LaboratoryRequestForm({
  encounters,
  tests,
  saving,
  onSubmit,
}: {
  encounters: ClinicalEncounterResponse[];
  tests: LaboratoryTestResponse[];
  saving: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Request a Laboratory Test</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={(event) => void onSubmit(event)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-medium">Your open encounter
            <select name="encounterId" className={FIELD_CLASS} required defaultValue="">
              <option value="" disabled>Select encounter</option>
              {encounters.filter((encounter) => encounter.status === "Draft" || encounter.status === "In Progress").map((encounter) => (
                <option key={encounter.encounterId} value={encounter.encounterId}>
                  {encounter.encounterId} · {encounter.patientId} · {encounter.status} · rev {encounter.revision}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">Test
            <select name="testId" className={FIELD_CLASS} required defaultValue="">
              <option value="" disabled>Select test</option>
              {tests.filter((item) => item.isActive).map((item) => (
                <option key={item.testId} value={item.testId}>{item.name} · {item.specimenType}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium sm:col-span-2">Clinical note (optional)
            <input name="clinicalNote" className={FIELD_CLASS} maxLength={1_000} />
          </label>
          <div className="sm:col-span-2 lg:col-span-4"><Button type="submit" size="sm" isLoading={saving}>Create request</Button></div>
        </form>
        <p className="mt-2 text-xs text-slate-500">Creating a request increments the encounter revision. Reload your clinical record before its next update.</p>
      </CardContent>
    </Card>
  );
}

function RequestCard({
  request,
  isTechnician,
  saving,
  updateStatus,
  recordResult,
  amendResult,
}: {
  request: LaboratoryRequestResponse;
  isTechnician: boolean;
  saving: boolean;
  updateStatus: (
    request: LaboratoryRequestResponse,
    status: "Sample Collected" | "In Progress" | "Cancelled",
    sampleReference?: string
  ) => Promise<void>;
  recordResult: (event: FormEvent<HTMLFormElement>, request: LaboratoryRequestResponse) => Promise<void>;
  amendResult: (event: FormEvent<HTMLFormElement>, request: LaboratoryRequestResponse) => Promise<void>;
}) {
  return (
    <article className="rounded-lg border border-slate-200 p-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <h3 className="font-semibold text-slate-900">{request.test.name}</h3>
          <p className="mt-1 text-sm text-slate-600">{request.patientName} · Patient ID: {request.patientId}</p>
          <p className="text-xs text-slate-500">Encounter {request.encounterId} · Requested by {request.doctorName}</p>
          {request.clinicalNote && <p className="mt-2 text-sm text-slate-700">Clinical note: {request.clinicalNote}</p>}
          {request.sampleReference && <p className="mt-2 text-sm text-slate-700">Sample reference: {request.sampleReference}</p>}
        </div>
        <span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-medium text-blue-800">{request.status}</span>
      </div>

      {request.result && (
        <section className="mt-3 rounded-md bg-slate-50 p-3" aria-label="Recorded result">
          <h4 className="text-sm font-semibold text-slate-800">Original result</h4>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
            {request.result.observations.map((observation, index) => (
              <li key={`${observation.analyte}-${index}`}>
                {observation.analyte}: {observation.value}{observation.unit ? ` ${observation.unit}` : ""}
                {observation.referenceRange ? ` · Reference: ${observation.referenceRange}` : ""}
              </li>
            ))}
          </ul>
          {request.result.narrative && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{request.result.narrative}</p>}
          <p className="mt-2 text-xs text-slate-500">Recorded by {request.result.authorName} · {new Date(request.result.createdAt).toLocaleString()}</p>
        </section>
      )}

      {request.amendments.length > 0 && (
        <section className="mt-3 space-y-2" aria-label="Result amendments">
          <h4 className="text-sm font-semibold text-amber-900">Appended corrections</h4>
          {request.amendments.map((amendment, index) => (
            <div key={`${amendment.createdAt}-${index}`} className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm">
              <p>{amendment.reason}</p>
              {amendment.observations.map((observation, observationIndex) => (
                <p key={`${observation.analyte}-${observationIndex}`}>
                  Corrected {observation.analyte}: {observation.value}{observation.unit ? ` ${observation.unit}` : ""}
                </p>
              ))}
              {amendment.narrative && <p>{amendment.narrative}</p>}
              <p className="mt-1 text-xs text-slate-600">{amendment.authorName} · {new Date(amendment.createdAt).toLocaleString()}</p>
            </div>
          ))}
        </section>
      )}

      <RequestActions
        request={request}
        isTechnician={isTechnician}
        saving={saving}
        updateStatus={updateStatus}
        recordResult={recordResult}
        amendResult={amendResult}
      />
    </article>
  );
}

function RequestActions({
  request,
  isTechnician,
  saving,
  updateStatus,
  recordResult,
  amendResult,
}: {
  request: LaboratoryRequestResponse;
  isTechnician: boolean;
  saving: boolean;
  updateStatus: (
    request: LaboratoryRequestResponse,
    status: "Sample Collected" | "In Progress" | "Cancelled",
    sampleReference?: string
  ) => Promise<void>;
  recordResult: (event: FormEvent<HTMLFormElement>, request: LaboratoryRequestResponse) => Promise<void>;
  amendResult: (event: FormEvent<HTMLFormElement>, request: LaboratoryRequestResponse) => Promise<void>;
}) {
  const [sampleReference, setSampleReference] = useState("");
  const canCancel = ["Requested", "Sample Collected", "In Progress"].includes(request.status);
  if (!isTechnician) return null;

  return (
    <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
      {request.status === "Requested" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void updateStatus(request, "Sample Collected", sampleReference);
          }}
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <label className="text-sm font-medium sm:min-w-64">Sample reference
            <input className={FIELD_CLASS} required maxLength={100} value={sampleReference} onChange={(event) => setSampleReference(event.target.value)} />
          </label>
          <Button size="sm" type="submit" isLoading={saving}>Mark sample collected</Button>
        </form>
      )}
      {request.status === "Sample Collected" && (
        <Button size="sm" isLoading={saving} onClick={() => void updateStatus(request, "In Progress")}>Start processing</Button>
      )}
      {request.status === "In Progress" && (
        <form onSubmit={(event) => void recordResult(event, request)} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-medium">Analyte
            <input name="analyte" className={FIELD_CLASS} required maxLength={120} />
          </label>
          <label className="text-xs font-medium">Observed value
            <input name="value" className={FIELD_CLASS} required maxLength={500} />
          </label>
          <label className="text-xs font-medium">Unit
            <input name="unit" className={FIELD_CLASS} maxLength={40} />
          </label>
          <label className="text-xs font-medium">Reference range
            <input name="referenceRange" className={FIELD_CLASS} maxLength={120} />
          </label>
          <label className="text-xs font-medium sm:col-span-2 lg:col-span-5">Narrative (optional)
            <textarea name="narrative" className={FIELD_CLASS} maxLength={2_000} />
          </label>
          <div className="sm:col-span-2 lg:col-span-5"><Button type="submit" size="sm" isLoading={saving}>Record result and complete</Button></div>
        </form>
      )}
      {request.canAmendResult && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-amber-800">Append a result correction</summary>
          <form onSubmit={(event) => void amendResult(event, request)} className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-medium">Corrected analyte
              <input name="analyte" className={FIELD_CLASS} required maxLength={120} />
            </label>
            <label className="text-xs font-medium">Corrected value
              <input name="value" className={FIELD_CLASS} required maxLength={500} />
            </label>
            <label className="text-xs font-medium">Unit
              <input name="unit" className={FIELD_CLASS} maxLength={40} />
            </label>
            <label className="text-xs font-medium">Reference range
              <input name="referenceRange" className={FIELD_CLASS} maxLength={120} />
            </label>
            <label className="text-xs font-medium sm:col-span-2">Reason for correction
              <textarea name="reason" className={FIELD_CLASS} required maxLength={1_000} />
            </label>
            <label className="text-xs font-medium sm:col-span-2">Narrative (optional)
              <textarea name="narrative" className={FIELD_CLASS} maxLength={2_000} />
            </label>
            <div className="sm:col-span-2"><Button type="submit" size="sm" variant="outline" isLoading={saving}>Append correction</Button></div>
          </form>
        </details>
      )}
      {canCancel && (
        <Button size="sm" variant="danger" isLoading={saving} onClick={() => void updateStatus(request, "Cancelled")}>Cancel request</Button>
      )}
    </div>
  );
}
