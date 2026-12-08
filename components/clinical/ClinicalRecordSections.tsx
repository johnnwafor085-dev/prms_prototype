"use client";

import { FormEvent } from "react";
import Button from "@/components/ui/Button";
import {
  ClinicalAmendmentResponse,
  ClinicalRecordResponse,
  ConsultationNoteResponse,
  DiagnosisResponse,
  PRESCRIPTION_FREQUENCY_VALUES,
  PRESCRIPTION_ROUTE_VALUES,
  PrescriptionResponse,
  TreatmentPlanResponse,
} from "@/types/clinicalEncounter";

export type ClinicalRecordMutation = (
  path: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>
) => Promise<boolean>;

export const CLINICAL_INPUT_CLASS =
  "h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600";
export const CLINICAL_TEXTAREA_CLASS =
  "min-h-24 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600";

export function clinicalFormText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function clinicalOptionalNumber(
  form: FormData,
  name: string
): number | undefined {
  const value = clinicalFormText(form, name);
  return value ? Number(value) : undefined;
}

function clinicalOptionalPair(
  firstName: string,
  secondName: string,
  form: FormData
): Record<string, string> {
  const first = clinicalFormText(form, firstName);
  const second = clinicalFormText(form, secondName);
  return first || second
    ? { [firstName]: first, [secondName]: second }
    : {};
}

interface SectionProps {
  record: ClinicalRecordResponse;
  canWrite: boolean;
  canAmend: boolean;
  isSaving: boolean;
  mutate: ClinicalRecordMutation;
}

interface AmendmentCurrent {
  description?: string;
  code?: string;
  codeSystem?: string;
  noteType?: "Initial" | "Progress";
  assessment?: string;
  title?: string;
  details?: string;
  medicationName?: string;
  strength?: string;
  dosage?: string;
  route?: PrescriptionResponse["route"];
  frequency?: PrescriptionResponse["frequency"];
  durationDays?: number;
  quantity?: number;
  quantityUnit?: string;
  instructions?: string;
}

function AmendmentForm({
  targetType,
  targetId,
  current,
  isSaving,
  mutate,
}: {
  targetType: "Diagnosis" | "ConsultationNote" | "TreatmentPlan" | "Prescription";
  targetId: string;
  current: AmendmentCurrent;
  isSaving: boolean;
  mutate: ClinicalRecordMutation;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let correctedContent: Record<string, unknown>;
    if (targetType === "Diagnosis") {
      const code = clinicalFormText(form, "correctedCode");
      const codeSystem = clinicalFormText(form, "correctedCodeSystem");
      correctedContent = {
        description: clinicalFormText(form, "correctedDescription"),
        ...(code || codeSystem ? { code, codeSystem } : {}),
      };
    } else if (targetType === "ConsultationNote") {
      correctedContent = {
        noteType: clinicalFormText(form, "correctedNoteType"),
        assessment: clinicalFormText(form, "correctedAssessment"),
      };
    } else if (targetType === "TreatmentPlan") {
      correctedContent = {
        title: clinicalFormText(form, "correctedTitle"),
        details: clinicalFormText(form, "correctedDetails"),
      };
    } else {
      const durationDays = clinicalOptionalNumber(form, "correctedDurationDays");
      const quantity = clinicalOptionalNumber(form, "correctedQuantity");
      const quantityUnit = clinicalFormText(form, "correctedQuantityUnit");
      correctedContent = {
        medicationName: clinicalFormText(form, "correctedMedicationName"),
        strength: clinicalFormText(form, "correctedStrength"),
        dosage: clinicalFormText(form, "correctedDosage"),
        route: clinicalFormText(form, "correctedRoute"),
        frequency: clinicalFormText(form, "correctedFrequency"),
        ...(durationDays !== undefined ? { durationDays } : {}),
        ...(quantity !== undefined ? { quantity } : {}),
        ...(quantityUnit ? { quantityUnit } : {}),
        instructions: clinicalFormText(form, "correctedInstructions"),
      };
    }
    await mutate("amendments", "POST", {
      targetType,
      targetId,
      reason: clinicalFormText(form, "reason"),
      correctedContent,
    });
  }

  return (
    <details className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3">
      <summary className="cursor-pointer text-sm font-medium text-amber-900">
        Append correction
      </summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        {targetType === "Diagnosis" && (
          <>
            <label className="block text-xs font-medium text-slate-700">
              Corrected description
              <input
                name="correctedDescription"
                required
                maxLength={500}
                defaultValue={current.description}
                className={`${CLINICAL_INPUT_CLASS} mt-1`}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Code
                <input
                  name="correctedCode"
                  maxLength={32}
                  defaultValue={current.code}
                  className={`${CLINICAL_INPUT_CLASS} mt-1`}
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Code system
                <input
                  name="correctedCodeSystem"
                  maxLength={40}
                  defaultValue={current.codeSystem}
                  className={`${CLINICAL_INPUT_CLASS} mt-1`}
                />
              </label>
            </div>
          </>
        )}
        {targetType === "ConsultationNote" && (
          <>
            <label className="block text-xs font-medium text-slate-700">
              Note type
              <select
                name="correctedNoteType"
                defaultValue={current.noteType}
                className={`${CLINICAL_INPUT_CLASS} mt-1`}
              >
                <option value="Initial">Initial</option>
                <option value="Progress">Progress</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Corrected assessment
              <textarea
                name="correctedAssessment"
                required
                maxLength={5_000}
                defaultValue={current.assessment}
                className={`${CLINICAL_TEXTAREA_CLASS} mt-1`}
              />
            </label>
          </>
        )}
        {targetType === "TreatmentPlan" && (
          <>
            <label className="block text-xs font-medium text-slate-700">
              Corrected title
              <input
                name="correctedTitle"
                required
                maxLength={200}
                defaultValue={current.title}
                className={`${CLINICAL_INPUT_CLASS} mt-1`}
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Corrected details
              <textarea
                name="correctedDetails"
                required
                maxLength={5_000}
                defaultValue={current.details}
                className={`${CLINICAL_TEXTAREA_CLASS} mt-1`}
              />
            </label>
          </>
        )}
        {targetType === "Prescription" && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Medication name
              <input name="correctedMedicationName" required maxLength={200} defaultValue={current.medicationName} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Strength (optional)
              <input name="correctedStrength" maxLength={100} defaultValue={current.strength} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Dosage
              <input name="correctedDosage" required maxLength={200} defaultValue={current.dosage} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Route
                <select name="correctedRoute" required defaultValue={current.route} className={`${CLINICAL_INPUT_CLASS} mt-1`}>
                  {PRESCRIPTION_ROUTE_VALUES.map((route) => <option key={route}>{route}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Frequency
                <select name="correctedFrequency" required defaultValue={current.frequency} className={`${CLINICAL_INPUT_CLASS} mt-1`}>
                  {PRESCRIPTION_FREQUENCY_VALUES.map((frequency) => <option key={frequency}>{frequency}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Duration in days (optional)
                <input name="correctedDurationDays" type="number" min="1" max="3650" step="1" defaultValue={current.durationDays} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Quantity (optional)
                <input name="correctedQuantity" type="number" min="0.01" max="10000" step="any" defaultValue={current.quantity} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Dispensing unit (optional; required for pharmacy dispensing)
              <input name="correctedQuantityUnit" maxLength={40} defaultValue={current.quantityUnit} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Instructions (optional)
              <textarea name="correctedInstructions" maxLength={2_000} defaultValue={current.instructions} className={`${CLINICAL_TEXTAREA_CLASS} mt-1`} />
            </label>
          </div>
        )}
        <label className="block text-xs font-medium text-slate-700">
          Reason for correction
          <textarea
            name="reason"
            required
            maxLength={1_000}
            className={`${CLINICAL_TEXTAREA_CLASS} mt-1 min-h-16`}
          />
        </label>
        <Button type="submit" size="sm" isLoading={isSaving}>
          Append correction
        </Button>
      </form>
    </details>
  );
}

function DiagnosisCard({
  entry,
  canWrite,
  canAmend,
  isSaving,
  mutate,
}: {
  entry: DiagnosisResponse;
  canWrite: boolean;
  canAmend: boolean;
  isSaving: boolean;
  mutate: ClinicalRecordMutation;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mutate(`diagnoses/${entry.diagnosisId}`, "PATCH", {
      description: clinicalFormText(form, "description"),
      ...clinicalOptionalPair("code", "codeSystem", form),
      isPrimary: form.get("isPrimary") === "on",
    });
  }

  return (
    <article className="mt-2 rounded-md bg-slate-50 p-3">
      <p className="text-sm font-medium">
        {entry.description} {entry.isPrimary ? "(Primary)" : ""}
      </p>
      {entry.code && (
        <p className="text-xs text-slate-600">
          {entry.code} · {entry.codeSystem}
        </p>
      )}
      <p className="text-xs text-slate-500">
        {entry.authorName} · {new Date(entry.createdAt).toLocaleString()}
      </p>
      {canWrite && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-blue-700">
            Edit diagnosis
          </summary>
          <form onSubmit={submit} className="mt-2 space-y-2">
            <input
              name="description"
              required
              maxLength={500}
              defaultValue={entry.description}
              aria-label="Diagnosis description"
              className={CLINICAL_INPUT_CLASS}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                name="code"
                maxLength={32}
                defaultValue={entry.code}
                aria-label="Diagnosis code"
                className={CLINICAL_INPUT_CLASS}
              />
              <input
                name="codeSystem"
                maxLength={40}
                defaultValue={entry.codeSystem}
                aria-label="Diagnosis code system"
                className={CLINICAL_INPUT_CLASS}
              />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input name="isPrimary" type="checkbox" defaultChecked={entry.isPrimary} />
              Primary diagnosis
            </label>
            <Button type="submit" size="sm" isLoading={isSaving}>
              Save diagnosis
            </Button>
          </form>
        </details>
      )}
      {canAmend && (
        <AmendmentForm
          targetType="Diagnosis"
          targetId={entry.diagnosisId}
          current={entry}
          isSaving={isSaving}
          mutate={mutate}
        />
      )}
    </article>
  );
}

export function DiagnosesSection(props: SectionProps) {
  const { record, canWrite, canAmend, isSaving, mutate } = props;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const saved = await mutate("diagnoses", "POST", {
      description: clinicalFormText(form, "description"),
      ...clinicalOptionalPair("code", "codeSystem", form),
      isPrimary: form.get("isPrimary") === "on",
    });
    if (saved) formElement.reset();
  }

  return (
    <section aria-labelledby={`diagnoses-${record.encounterId}`}>
      <h4 id={`diagnoses-${record.encounterId}`} className="font-medium text-slate-900">
        Diagnoses
      </h4>
      {record.diagnoses.map((entry) => (
        <DiagnosisCard
          key={entry.diagnosisId}
          entry={entry}
          canWrite={canWrite}
          canAmend={canAmend}
          isSaving={isSaving}
          mutate={mutate}
        />
      ))}
      {record.diagnoses.length === 0 && (
        <p className="mt-1 text-sm text-slate-500">No diagnoses recorded.</p>
      )}
      {canWrite && (
        <form onSubmit={submit} className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-700 sm:col-span-2">
            Diagnosis description
            <input
              name="description"
              required
              maxLength={500}
              className={`${CLINICAL_INPUT_CLASS} mt-1`}
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Code
            <input name="code" maxLength={32} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Code system
            <input
              name="codeSystem"
              maxLength={40}
              className={`${CLINICAL_INPUT_CLASS} mt-1`}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-2">
            <input name="isPrimary" type="checkbox" />
            Primary diagnosis
          </label>
          <Button type="submit" size="sm" isLoading={isSaving}>
            Add diagnosis
          </Button>
        </form>
      )}
    </section>
  );
}

function ConsultationNoteCard({
  entry,
  canWrite,
  canAmend,
  isSaving,
  mutate,
}: {
  entry: ConsultationNoteResponse;
  canWrite: boolean;
  canAmend: boolean;
  isSaving: boolean;
  mutate: ClinicalRecordMutation;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mutate(`consultation-notes/${entry.noteId}`, "PATCH", {
      noteType: clinicalFormText(form, "noteType"),
      presentingConcern: clinicalFormText(form, "presentingConcern"),
      history: clinicalFormText(form, "history"),
      examination: clinicalFormText(form, "examination"),
      assessment: clinicalFormText(form, "assessment"),
      planSummary: clinicalFormText(form, "planSummary"),
    });
  }

  return (
    <article className="mt-2 rounded-md bg-slate-50 p-3">
      <p className="text-xs font-medium uppercase text-slate-600">{entry.noteType} note</p>
      {entry.presentingConcern && <p className="mt-1 text-sm">Concern: {entry.presentingConcern}</p>}
      {entry.history && <p className="mt-1 text-sm">History: {entry.history}</p>}
      {entry.examination && <p className="mt-1 text-sm">Examination: {entry.examination}</p>}
      <p className="mt-1 whitespace-pre-wrap text-sm">Assessment: {entry.assessment}</p>
      {entry.planSummary && <p className="mt-1 text-sm">Plan: {entry.planSummary}</p>}
      <p className="mt-1 text-xs text-slate-500">
        {entry.authorName} · {new Date(entry.createdAt).toLocaleString()}
      </p>
      {canWrite && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-blue-700">
            Edit consultation note
          </summary>
          <form onSubmit={submit} className="mt-2 space-y-2">
            <select
              name="noteType"
              defaultValue={entry.noteType}
              aria-label="Note type"
              className={CLINICAL_INPUT_CLASS}
            >
              <option value="Initial">Initial</option>
              <option value="Progress">Progress</option>
            </select>
            <textarea name="presentingConcern" maxLength={2_000} defaultValue={entry.presentingConcern} aria-label="Presenting concern" className={CLINICAL_TEXTAREA_CLASS} />
            <textarea name="history" maxLength={5_000} defaultValue={entry.history} aria-label="History" className={CLINICAL_TEXTAREA_CLASS} />
            <textarea name="examination" maxLength={5_000} defaultValue={entry.examination} aria-label="Examination" className={CLINICAL_TEXTAREA_CLASS} />
            <textarea name="assessment" required maxLength={5_000} defaultValue={entry.assessment} aria-label="Assessment" className={CLINICAL_TEXTAREA_CLASS} />
            <textarea name="planSummary" maxLength={3_000} defaultValue={entry.planSummary} aria-label="Plan summary" className={CLINICAL_TEXTAREA_CLASS} />
            <Button type="submit" size="sm" isLoading={isSaving}>Save note</Button>
          </form>
        </details>
      )}
      {canAmend && (
        <AmendmentForm
          targetType="ConsultationNote"
          targetId={entry.noteId}
          current={entry}
          isSaving={isSaving}
          mutate={mutate}
        />
      )}
    </article>
  );
}

export function ConsultationNotesSection(props: SectionProps) {
  const { record, canWrite, canAmend, isSaving, mutate } = props;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const saved = await mutate("consultation-notes", "POST", {
      noteType: clinicalFormText(form, "noteType"),
      presentingConcern: clinicalFormText(form, "presentingConcern"),
      history: clinicalFormText(form, "history"),
      examination: clinicalFormText(form, "examination"),
      assessment: clinicalFormText(form, "assessment"),
      planSummary: clinicalFormText(form, "planSummary"),
    });
    if (saved) formElement.reset();
  }

  return (
    <section aria-labelledby={`notes-${record.encounterId}`}>
      <h4 id={`notes-${record.encounterId}`} className="font-medium text-slate-900">
        Consultation notes
      </h4>
      {record.consultationNotes.map((entry) => (
        <ConsultationNoteCard
          key={entry.noteId}
          entry={entry}
          canWrite={canWrite}
          canAmend={canAmend}
          isSaving={isSaving}
          mutate={mutate}
        />
      ))}
      {record.consultationNotes.length === 0 && (
        <p className="mt-1 text-sm text-slate-500">
          No consultation notes recorded. A valid note is required before completion.
        </p>
      )}
      {canWrite && (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            Note type
            <select name="noteType" defaultValue="Initial" className={`${CLINICAL_INPUT_CLASS} mt-1`}>
              <option value="Initial">Initial</option>
              <option value="Progress">Progress</option>
            </select>
          </label>
          <textarea name="presentingConcern" maxLength={2_000} aria-label="Presenting concern" placeholder="Presenting concern (optional)" className={CLINICAL_TEXTAREA_CLASS} />
          <textarea name="history" maxLength={5_000} aria-label="History" placeholder="History (optional)" className={CLINICAL_TEXTAREA_CLASS} />
          <textarea name="examination" maxLength={5_000} aria-label="Examination" placeholder="Examination (optional)" className={CLINICAL_TEXTAREA_CLASS} />
          <label className="block text-xs font-medium text-slate-700">
            Assessment
            <textarea name="assessment" required maxLength={5_000} className={`${CLINICAL_TEXTAREA_CLASS} mt-1`} />
          </label>
          <textarea name="planSummary" maxLength={3_000} aria-label="Plan summary" placeholder="Plan summary (optional)" className={CLINICAL_TEXTAREA_CLASS} />
          <Button type="submit" size="sm" isLoading={isSaving}>Add consultation note</Button>
        </form>
      )}
    </section>
  );
}

function TreatmentPlanCard({
  entry,
  canWrite,
  canAmend,
  isSaving,
  mutate,
}: {
  entry: TreatmentPlanResponse;
  canWrite: boolean;
  canAmend: boolean;
  isSaving: boolean;
  mutate: ClinicalRecordMutation;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reviewDate = clinicalFormText(form, "reviewDate");
    await mutate(`treatment-plans/${entry.planId}`, "PATCH", {
      title: clinicalFormText(form, "title"),
      details: clinicalFormText(form, "details"),
      rationale: clinicalFormText(form, "rationale"),
      ...(reviewDate ? { reviewDate } : {}),
    });
  }

  return (
    <article className="mt-2 rounded-md bg-slate-50 p-3">
      <p className="text-sm font-medium">{entry.title}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm">{entry.details}</p>
      {entry.rationale && <p className="mt-1 text-sm">Rationale: {entry.rationale}</p>}
      {entry.reviewDate && <p className="mt-1 text-xs text-slate-500">Review: {entry.reviewDate}</p>}
      <p className="mt-1 text-xs text-slate-500">
        {entry.authorName} · {new Date(entry.createdAt).toLocaleString()}
      </p>
      {canWrite && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-blue-700">
            Edit treatment plan
          </summary>
          <form onSubmit={submit} className="mt-2 space-y-2">
            <input name="title" required maxLength={200} defaultValue={entry.title} aria-label="Treatment plan title" className={CLINICAL_INPUT_CLASS} />
            <textarea name="details" required maxLength={5_000} defaultValue={entry.details} aria-label="Treatment plan details" className={CLINICAL_TEXTAREA_CLASS} />
            <textarea name="rationale" maxLength={3_000} defaultValue={entry.rationale} aria-label="Treatment plan rationale" className={CLINICAL_TEXTAREA_CLASS} />
            <input name="reviewDate" type="date" defaultValue={entry.reviewDate} aria-label="Review date" className={CLINICAL_INPUT_CLASS} />
            <Button type="submit" size="sm" isLoading={isSaving}>Save treatment plan</Button>
          </form>
        </details>
      )}
      {canAmend && (
        <AmendmentForm
          targetType="TreatmentPlan"
          targetId={entry.planId}
          current={entry}
          isSaving={isSaving}
          mutate={mutate}
        />
      )}
    </article>
  );
}

export function TreatmentPlansSection(props: SectionProps) {
  const { record, canWrite, canAmend, isSaving, mutate } = props;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const reviewDate = clinicalFormText(form, "reviewDate");
    const saved = await mutate("treatment-plans", "POST", {
      title: clinicalFormText(form, "title"),
      details: clinicalFormText(form, "details"),
      rationale: clinicalFormText(form, "rationale"),
      ...(reviewDate ? { reviewDate } : {}),
    });
    if (saved) formElement.reset();
  }

  return (
    <section aria-labelledby={`plans-${record.encounterId}`}>
      <h4 id={`plans-${record.encounterId}`} className="font-medium text-slate-900">
        Treatment plans
      </h4>
      {record.treatmentPlans.map((entry) => (
        <TreatmentPlanCard
          key={entry.planId}
          entry={entry}
          canWrite={canWrite}
          canAmend={canAmend}
          isSaving={isSaving}
          mutate={mutate}
        />
      ))}
      {record.treatmentPlans.length === 0 && (
        <p className="mt-1 text-sm text-slate-500">No treatment plans recorded.</p>
      )}
      {canWrite && (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            Plan title
            <input name="title" required maxLength={200} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Plan details
            <textarea name="details" required maxLength={5_000} className={`${CLINICAL_TEXTAREA_CLASS} mt-1`} />
          </label>
          <textarea name="rationale" maxLength={3_000} aria-label="Treatment-plan rationale" placeholder="Rationale (optional)" className={CLINICAL_TEXTAREA_CLASS} />
          <label className="block text-xs font-medium text-slate-700">
            Review date
            <input name="reviewDate" type="date" className={`${CLINICAL_INPUT_CLASS} mt-1`} />
          </label>
          <Button type="submit" size="sm" isLoading={isSaving}>Add treatment plan</Button>
        </form>
      )}
    </section>
  );
}

function PrescriptionCard({
  entry,
  canWrite,
  canAmend,
  isSaving,
  mutate,
}: {
  entry: PrescriptionResponse;
  canWrite: boolean;
  canAmend: boolean;
  isSaving: boolean;
  mutate: ClinicalRecordMutation;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const durationDays = clinicalOptionalNumber(form, "durationDays");
    const quantity = clinicalOptionalNumber(form, "quantity");
    const quantityUnit = clinicalFormText(form, "quantityUnit");
    await mutate(`prescriptions/${entry.prescriptionId}`, "PATCH", {
      medicationName: clinicalFormText(form, "medicationName"),
      strength: clinicalFormText(form, "strength"),
      dosage: clinicalFormText(form, "dosage"),
      route: clinicalFormText(form, "route"),
      frequency: clinicalFormText(form, "frequency"),
      ...(durationDays !== undefined ? { durationDays } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...(quantityUnit ? { quantityUnit } : {}),
      instructions: clinicalFormText(form, "instructions"),
    });
  }

  return (
    <article className="mt-2 rounded-md bg-slate-50 p-3">
      <p className="text-sm font-medium">{entry.medicationName}</p>
      {entry.strength && <p className="mt-1 text-sm">Strength: {entry.strength}</p>}
      <p className="mt-1 text-sm">Dosage: {entry.dosage}</p>
      <p className="mt-1 text-sm">{entry.route} · {entry.frequency}</p>
      {entry.durationDays !== undefined && <p className="mt-1 text-sm">Duration: {entry.durationDays} days</p>}
      {entry.quantity !== undefined && <p className="mt-1 text-sm">Quantity: {entry.quantity}{entry.quantityUnit ? ` ${entry.quantityUnit}` : ""}</p>}
      {entry.instructions && <p className="mt-1 whitespace-pre-wrap text-sm">Instructions: {entry.instructions}</p>}
      <p className="mt-1 text-xs text-slate-500">
        Prescribed by {entry.prescribedByName} · {new Date(entry.createdAt).toLocaleString()}
      </p>
      {canWrite && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-blue-700">
            Edit prescription
          </summary>
          <form onSubmit={submit} className="mt-2 space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Medication name
              <input name="medicationName" required maxLength={200} defaultValue={entry.medicationName} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Strength (optional)
              <input name="strength" maxLength={100} defaultValue={entry.strength} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Dosage
              <input name="dosage" required maxLength={200} defaultValue={entry.dosage} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Route
                <select name="route" required defaultValue={entry.route} className={CLINICAL_INPUT_CLASS}>
                  {PRESCRIPTION_ROUTE_VALUES.map((route) => <option key={route}>{route}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Frequency
                <select name="frequency" required defaultValue={entry.frequency} className={CLINICAL_INPUT_CLASS}>
                  {PRESCRIPTION_FREQUENCY_VALUES.map((frequency) => <option key={frequency}>{frequency}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Duration in days (optional)
                <input name="durationDays" type="number" min="1" max="3650" step="1" defaultValue={entry.durationDays} className={CLINICAL_INPUT_CLASS} />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Quantity (optional)
                <input name="quantity" type="number" min="0.01" max="10000" step="any" defaultValue={entry.quantity} className={CLINICAL_INPUT_CLASS} />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Dispensing unit (optional; required for pharmacy dispensing)
              <input name="quantityUnit" maxLength={40} defaultValue={entry.quantityUnit} className={CLINICAL_INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Instructions (optional)
              <textarea name="instructions" maxLength={2_000} defaultValue={entry.instructions} className={CLINICAL_TEXTAREA_CLASS} />
            </label>
            <Button type="submit" size="sm" isLoading={isSaving}>Save prescription</Button>
          </form>
        </details>
      )}
      {canAmend && (
        <AmendmentForm
          targetType="Prescription"
          targetId={entry.prescriptionId}
          current={entry}
          isSaving={isSaving}
          mutate={mutate}
        />
      )}
    </article>
  );
}

export function PrescriptionsSection(props: SectionProps) {
  const { record, canWrite, canAmend, isSaving, mutate } = props;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const durationDays = clinicalOptionalNumber(form, "durationDays");
    const quantity = clinicalOptionalNumber(form, "quantity");
    const quantityUnit = clinicalFormText(form, "quantityUnit");
    const saved = await mutate("prescriptions", "POST", {
      medicationName: clinicalFormText(form, "medicationName"),
      strength: clinicalFormText(form, "strength"),
      dosage: clinicalFormText(form, "dosage"),
      route: clinicalFormText(form, "route"),
      frequency: clinicalFormText(form, "frequency"),
      ...(durationDays !== undefined ? { durationDays } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...(quantityUnit ? { quantityUnit } : {}),
      instructions: clinicalFormText(form, "instructions"),
    });
    if (saved) formElement.reset();
  }

  return (
    <section aria-labelledby={`prescriptions-${record.encounterId}`}>
      <h4 id={`prescriptions-${record.encounterId}`} className="font-medium text-slate-900">
        Prescriptions
      </h4>
      {record.prescriptions.map((entry) => (
        <PrescriptionCard
          key={entry.prescriptionId}
          entry={entry}
          canWrite={canWrite}
          canAmend={canAmend}
          isSaving={isSaving}
          mutate={mutate}
        />
      ))}
      {record.prescriptions.length === 0 && (
        <p className="mt-1 text-sm text-slate-500">No prescriptions recorded.</p>
      )}
      {canWrite && (
        <form onSubmit={submit} className="mt-3 space-y-2 rounded-md border border-slate-200 p-3">
          <label className="block text-xs font-medium text-slate-700">
            Medication name
            <input name="medicationName" required maxLength={200} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Strength (optional)
            <input name="strength" maxLength={100} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Dosage
            <input name="dosage" required maxLength={200} className={`${CLINICAL_INPUT_CLASS} mt-1`} />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-700">
              Route
              <select name="route" required defaultValue="Oral" className={CLINICAL_INPUT_CLASS}>
                {PRESCRIPTION_ROUTE_VALUES.map((route) => <option key={route}>{route}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Frequency
              <select name="frequency" required defaultValue="Once daily" className={CLINICAL_INPUT_CLASS}>
                {PRESCRIPTION_FREQUENCY_VALUES.map((frequency) => <option key={frequency}>{frequency}</option>)}
              </select>
            </label>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-700">
              Duration in days (optional)
              <input name="durationDays" type="number" min="1" max="3650" step="1" className={CLINICAL_INPUT_CLASS} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Quantity (optional)
              <input name="quantity" type="number" min="0.01" max="10000" step="any" className={CLINICAL_INPUT_CLASS} />
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-700">
            Dispensing unit (optional; required for pharmacy dispensing)
            <input name="quantityUnit" maxLength={40} className={CLINICAL_INPUT_CLASS} />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Instructions (optional)
            <textarea name="instructions" maxLength={2_000} className={CLINICAL_TEXTAREA_CLASS} />
          </label>
          <Button type="submit" size="sm" isLoading={isSaving}>Add prescription</Button>
        </form>
      )}
    </section>
  );
}

export function AmendmentsSection({
  amendments,
  encounterId,
}: {
  amendments: ClinicalAmendmentResponse[];
  encounterId: string;
}) {
  return (
    <section aria-labelledby={`amendments-${encounterId}`}>
      <h4 id={`amendments-${encounterId}`} className="font-medium text-slate-900">
        Amendments
      </h4>
      {amendments.length === 0 && (
        <p className="mt-1 text-sm text-slate-500">No amendments recorded.</p>
      )}
      <ol className="mt-2 space-y-2">
        {amendments.map((amendment) => (
          <li key={amendment.amendmentId} className="rounded-md border border-amber-200 p-3">
            <p className="text-sm font-medium">
              {amendment.targetType} correction · {amendment.authorName}
            </p>
            <p className="text-xs text-slate-500">
              {new Date(amendment.createdAt).toLocaleString()}
            </p>
            <p className="mt-1 text-sm">Reason: {amendment.reason}</p>
            <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-slate-700">
              {JSON.stringify(amendment.correctedContent, null, 2)}
            </pre>
          </li>
        ))}
      </ol>
    </section>
  );
}
