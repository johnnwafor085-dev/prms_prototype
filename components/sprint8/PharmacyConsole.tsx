"use client";

import { FormEvent, useCallback, useContext, useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { DashboardRoleContext } from "@/components/layout/DashboardRoleContext";
import { isMedicineMatch } from "@/lib/pharmacyPolicy";
import { UserRole } from "@/types";
import {
  DispenseResponse,
  MedicineResponse,
  PrescriptionForDispensing,
} from "@/types/pharmacy";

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

export default function PharmacyConsole() {
  const role = useContext(DashboardRoleContext);
  const canWrite = role === UserRole.PHARMACIST;
  const [medicines, setMedicines] = useState<MedicineResponse[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionForDispensing[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [medicineData, prescriptionData] = await Promise.all([
        apiRequest<{ medicines: MedicineResponse[] }>("/api/pharmacy/medicines"),
        apiRequest<{ prescriptions: PrescriptionForDispensing[] }>("/api/pharmacy/prescriptions"),
      ]);
      setMedicines(medicineData.medicines);
      setPrescriptions(prescriptionData.prescriptions);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load pharmacy data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function createMedicine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/pharmacy/medicines", {
        method: "POST",
        body: JSON.stringify({
          code: form.get("code"),
          name: form.get("name"),
          strength: form.get("strength"),
          dosageForm: form.get("dosageForm"),
          dispensingUnit: form.get("dispensingUnit"),
        }),
      });
      formElement.reset();
      setNotice("Medicine added to the catalogue.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create medicine.");
    } finally {
      setSaving(false);
    }
  }

  async function adjustInventory(
    event: FormEvent<HTMLFormElement>,
    medicine: MedicineResponse
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/pharmacy/medicines/${medicine.medicineId}/inventory`, {
        method: "POST",
        body: JSON.stringify({
          direction: String(form.get("direction") ?? ""),
          quantity: Number(form.get("quantity")),
          reason: String(form.get("reason") ?? ""),
        }),
      });
      setNotice(`Stock updated for ${medicine.name}.`);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update stock.");
    } finally {
      setSaving(false);
    }
  }

  async function dispense(
    event: FormEvent<HTMLFormElement>,
    prescription: PrescriptionForDispensing
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ dispense: DispenseResponse }>("/api/pharmacy/dispenses", {
        method: "POST",
        body: JSON.stringify({
          encounterId: prescription.encounterId,
          prescriptionId: prescription.prescriptionId,
          medicineId: String(form.get("medicineId") ?? ""),
        }),
      });
      setNotice(`Dispensed ${result.dispense.quantity} ${result.dispense.unit} for ${result.dispense.patientName}.`);
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to dispense prescription.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p role="status" className="text-sm text-slate-600">Loading pharmacy data…</p>;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Pharmacy Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Inventory is tracked in the catalogue dispensing unit. Only completed, quantified prescriptions can be dispensed.
        </p>
      </header>
      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      <Card>
        <CardHeader><CardTitle>Medicine Catalogue and Inventory</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {medicines.length === 0 ? (
            <p className="text-sm text-slate-500">No medicines are configured.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {medicines.map((medicine) => (
                <article key={medicine.medicineId} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-slate-900">{medicine.name} · {medicine.strength}</h3>
                      <p className="mt-1 text-xs text-slate-500">{medicine.code} · {medicine.dosageForm}</p>
                    </div>
                    <span className={`rounded-full px-2 py-1 text-xs font-medium ${medicine.isActive ? "bg-green-50 text-green-800" : "bg-slate-100 text-slate-700"}`}>
                      {medicine.isActive ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-slate-700">
                    Stock: <strong>{medicine.stockOnHand}</strong> {medicine.dispensingUnit}
                  </p>
                  {canWrite && medicine.isActive && (
                    <form onSubmit={(event) => void adjustInventory(event, medicine)} className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-3">
                      <label className="text-xs font-medium">Action
                        <select name="direction" className={FIELD_CLASS} defaultValue="RECEIVE">
                          <option value="RECEIVE">Receive</option>
                          <option value="REMOVE">Remove</option>
                        </select>
                      </label>
                      <label className="text-xs font-medium">Quantity
                        <input name="quantity" className={FIELD_CLASS} type="number" min="0.01" step="any" required />
                      </label>
                      <label className="text-xs font-medium sm:col-span-3">Reason
                        <input name="reason" className={FIELD_CLASS} maxLength={500} required />
                      </label>
                      <div className="sm:col-span-3"><Button size="sm" type="submit" variant="outline" isLoading={saving}>Record adjustment</Button></div>
                    </form>
                  )}
                </article>
              ))}
            </div>
          )}

          {canWrite && (
            <form onSubmit={createMedicine} className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-sm font-medium">Catalogue code
                <input name="code" className={FIELD_CLASS} required maxLength={40} />
              </label>
              <label className="text-sm font-medium">Medicine name
                <input name="name" className={FIELD_CLASS} required maxLength={160} />
              </label>
              <label className="text-sm font-medium">Strength
                <input name="strength" className={FIELD_CLASS} required maxLength={100} />
              </label>
              <label className="text-sm font-medium">Dosage form
                <input name="dosageForm" className={FIELD_CLASS} required maxLength={80} />
              </label>
              <label className="text-sm font-medium">Dispensing unit
                <input name="dispensingUnit" className={FIELD_CLASS} required maxLength={40} />
              </label>
              <div className="sm:col-span-2 lg:col-span-5"><Button type="submit" size="sm" isLoading={saving}>Add medicine</Button></div>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Completed Prescription Queue</CardTitle></CardHeader>
        <CardContent>
          {prescriptions.length === 0 ? (
            <p className="text-sm text-slate-500">No prescriptions are available for dispensing.</p>
          ) : (
            <div className="space-y-3">
              {prescriptions.map((prescription) => (
                <PrescriptionCard
                  key={`${prescription.encounterId}:${prescription.prescriptionId}`}
                  prescription={prescription}
                  medicines={medicines}
                  canWrite={canWrite}
                  saving={saving}
                  onDispense={dispense}
                />
              ))}
            </div>
          )}
          <p className="mt-4 text-xs text-slate-500">Queue shows the latest 100 completed encounters. Partial fills and repeat dispensing are not enabled.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function PrescriptionCard({
  prescription,
  medicines,
  canWrite,
  saving,
  onDispense,
}: {
  prescription: PrescriptionForDispensing;
  medicines: MedicineResponse[];
  canWrite: boolean;
  saving: boolean;
  onDispense: (
    event: FormEvent<HTMLFormElement>,
    prescription: PrescriptionForDispensing
  ) => Promise<void>;
}) {
  const matches = medicines.filter(
    (medicine) => medicine.isActive && isMedicineMatch(prescription, medicine)
  );
  return (
    <article className="rounded-lg border border-slate-200 p-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <h3 className="font-semibold text-slate-900">
            {prescription.medicationName}{prescription.strength ? ` · ${prescription.strength}` : ""}
          </h3>
          <p className="mt-1 text-sm text-slate-700">
            {prescription.patientName} · Patient ID: {prescription.patientId}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {prescription.dosage} · {prescription.route} · {prescription.frequency}
          </p>
          <p className="text-sm text-slate-600">
            Quantity: {prescription.quantity ?? "Not specified"} {prescription.quantityUnit ?? ""}
          </p>
          <p className="text-xs text-slate-500">Encounter {prescription.encounterId}</p>
        </div>
        <PrescriptionStatus isDispensed={prescription.isDispensed} />
      </div>
      <PrescriptionAvailability prescription={prescription} matches={matches} />
      <DispenseForm
        prescription={prescription}
        matches={matches}
        canWrite={canWrite}
        saving={saving}
        onDispense={onDispense}
      />
    </article>
  );
}

function PrescriptionStatus({ isDispensed }: { isDispensed: boolean }) {
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-medium ${isDispensed ? "bg-slate-100 text-slate-700" : "bg-blue-50 text-blue-800"}`}>
      {isDispensed ? "Dispensed" : "Awaiting dispensing"}
    </span>
  );
}

function PrescriptionAvailability({
  prescription,
  matches,
}: {
  prescription: PrescriptionForDispensing;
  matches: MedicineResponse[];
}) {
  if (prescription.isDispensed) return null;
  if (prescription.unavailableReason) {
    return <p className="mt-2 text-sm text-amber-800">{prescription.unavailableReason}</p>;
  }
  if (matches.length === 0) {
    return (
      <p className="mt-2 text-sm text-amber-800">
        No active catalogue item exactly matches the prescribed name, strength, and unit.
      </p>
    );
  }
  return null;
}

function DispenseForm({
  prescription,
  matches,
  canWrite,
  saving,
  onDispense,
}: {
  prescription: PrescriptionForDispensing;
  matches: MedicineResponse[];
  canWrite: boolean;
  saving: boolean;
  onDispense: (
    event: FormEvent<HTMLFormElement>,
    prescription: PrescriptionForDispensing
  ) => Promise<void>;
}) {
  if (!canWrite || prescription.isDispensed || matches.length === 0) return null;
  return (
    <form
      onSubmit={(event) => void onDispense(event, prescription)}
      className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
    >
      <label className="text-sm font-medium sm:min-w-72">Confirm catalogue medicine
        <select name="medicineId" className={FIELD_CLASS} required defaultValue="">
          <option value="" disabled>Select exact match</option>
          {matches.map((medicine) => (
            <option key={medicine.medicineId} value={medicine.medicineId}>
              {medicine.name} · {medicine.strength} · stock {medicine.stockOnHand} {medicine.dispensingUnit}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" size="sm" isLoading={saving}>Dispense full quantity</Button>
    </form>
  );
}
