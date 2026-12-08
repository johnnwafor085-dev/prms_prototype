"use client";

import { useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { ManagementReportResponse } from "@/types/report";

interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data?: T;
}

export default function ManagementReportConsole() {
  const [report, setReport] = useState<ManagementReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/reports");
        const body = (await response.json()) as ApiEnvelope<{ report: ManagementReportResponse }>;
        if (!active) return;
        if (!response.ok || !body.success || !body.data) throw new Error(body.message);
        setReport(body.data.report);
      } catch (requestError) {
        if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load report.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  if (loading) return <p className="text-sm text-slate-500">Loading management report...</p>;
  if (error) return <Alert variant="error" title="Report error">{error}</Alert>;
  if (!report) return <Alert variant="warning" title="No report">No report data is available.</Alert>;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardHeader><CardTitle>Patient registrations</CardTitle></CardHeader><CardContent><p className="text-3xl font-semibold">{report.patientRegistration.registered}</p></CardContent></Card>
        <Card><CardHeader><CardTitle>Appointments</CardTitle></CardHeader><CardContent><p className="text-3xl font-semibold">{report.appointments.total}</p></CardContent></Card>
        <Card><CardHeader><CardTitle>Dispenses</CardTitle></CardHeader><CardContent><p className="text-3xl font-semibold">{report.pharmacy.dispenses}</p></CardContent></Card>
        <Card><CardHeader><CardTitle>Laboratory requests</CardTitle></CardHeader><CardContent><p className="text-3xl font-semibold">{report.laboratory.requests}</p></CardContent></Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Appointments</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-slate-500">Scheduled</dt><dd className="font-semibold">{report.appointments.scheduled}</dd></div>
              <div><dt className="text-slate-500">Completed</dt><dd className="font-semibold">{report.appointments.completed}</dd></div>
              <div><dt className="text-slate-500">No-show</dt><dd className="font-semibold">{report.appointments.noShow}</dd></div>
              <div><dt className="text-slate-500">Cancelled</dt><dd className="font-semibold">{report.appointments.cancelled}</dd></div>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Financial reconciliation</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm">Payment records: <strong>{report.financial.paymentCount}</strong></p>
            <p className="mt-2 text-sm">Reconciles: <strong>{report.reconciliation.reconciles ? "Yes" : "No"}</strong></p>
            <div className="mt-3 space-y-1 text-sm">
              {Object.entries(report.financial.outstandingMinorByCurrency).map(([currency, amount]) =>
                <p key={currency}>Outstanding {currency}: <strong>{amount}</strong></p>
              )}
              {Object.keys(report.financial.outstandingMinorByCurrency).length === 0 && <p>No outstanding balances.</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
