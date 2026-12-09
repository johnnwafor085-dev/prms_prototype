"use client";

import { FormEvent, useContext, useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { DashboardRoleContext } from "@/components/layout/DashboardRoleContext";
import { InvoiceResponse, PaymentResponse, ServiceChargeResponse } from "@/types/billing";
import { UserRole } from "@/types";

interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data?: T;
}

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200";

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  const body = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !body.success || body.data === undefined) {
    throw new Error(body.message || "The request could not be completed.");
  }
  return body.data;
}

export default function BillingConsole() {
  const role = useContext(DashboardRoleContext);
  const canConfigureCharges = role === UserRole.ADMIN;
  const canTransact = role === UserRole.RECEPTIONIST;
  const [charges, setCharges] = useState<ServiceChargeResponse[]>([]);
  const [invoices, setInvoices] = useState<InvoiceResponse[]>([]);
  const [payments, setPayments] = useState<PaymentResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const [chargeData, invoiceData, paymentData] = await Promise.all([
        apiRequest<{ serviceCharges: ServiceChargeResponse[] }>("/api/billing/service-charges"),
        apiRequest<{ invoices: InvoiceResponse[] }>("/api/billing/invoices"),
        apiRequest<{ payments: PaymentResponse[] }>("/api/billing/payments"),
      ]);
      setCharges(chargeData.serviceCharges);
      setInvoices(invoiceData.invoices);
      setPayments(paymentData.payments);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load billing data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function createCharge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/billing/service-charges", {
        method: "POST",
        body: JSON.stringify({
          code: form.get("code"),
          name: form.get("name"),
          description: form.get("description") || undefined,
          amountMinor: Number(form.get("amountMinor")),
          currency: form.get("currency"),
        }),
      });
      event.currentTarget.reset();
      setNotice("Service charge saved.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save service charge.");
    } finally {
      setSaving(false);
    }
  }

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/billing/invoices", {
        method: "POST",
        body: JSON.stringify({
          patientId: form.get("patientId"),
          currency: form.get("currency"),
          items: [{
            chargeId: form.get("chargeId"),
            quantity: Number(form.get("quantity")),
          }],
        }),
      });
      event.currentTarget.reset();
      setNotice("Invoice created as Draft.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create invoice.");
    } finally {
      setSaving(false);
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/billing/payments", {
        method: "POST",
        body: JSON.stringify({
          amountMinor: Number(form.get("amountMinor")),
          currency: form.get("currency"),
          method: form.get("method"),
          reference: form.get("reference") || undefined,
          idempotencyKey: form.get("idempotencyKey"),
          allocations: [{
            invoiceId: form.get("invoiceId"),
            amountMinor: Number(form.get("amountMinor")),
          }],
        }),
      });
      event.currentTarget.reset();
      setNotice("Payment recorded.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to record payment.");
    } finally {
      setSaving(false);
    }
  }

  async function transitionInvoice(invoiceId: string, action: "issue" | "void") {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/billing/invoices/${invoiceId}/${action}`, { method: "POST" });
      setNotice(action === "issue" ? "Invoice issued." : "Invoice voided.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update invoice.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && <Alert variant="error" title="Billing error">{error}</Alert>}
      {notice && <Alert variant="success" title="Success">{notice}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        {canConfigureCharges && (
          <Card>
            <CardHeader><CardTitle>Service charge configuration</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={createCharge} className="space-y-3">
                <label className="block text-sm">Code<input name="code" className={inputClass} required /></label>
                <label className="block text-sm">Name<input name="name" className={inputClass} required /></label>
                <label className="block text-sm">Description<textarea name="description" className={inputClass} /></label>
                <label className="block text-sm">Amount in minor units<input name="amountMinor" type="number" min="1" className={inputClass} required /></label>
                <label className="block text-sm">Currency<select name="currency" className={inputClass}><option>NGN</option><option>USD</option><option>EUR</option><option>GBP</option></select></label>
                <Button type="submit" disabled={saving}>Save charge</Button>
              </form>
            </CardContent>
          </Card>
        )}

        {canTransact && <Card>
          <CardHeader><CardTitle>Create invoice</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={createInvoice} className="space-y-3">
              <label className="block text-sm">Patient ID<input name="patientId" className={inputClass} required /></label>
              <label className="block text-sm">Service charge
                <select name="chargeId" className={inputClass} required>
                  <option value="">Select charge</option>
                  {charges.filter((charge) => charge.isActive).map((charge) =>
                    <option key={charge.chargeId} value={charge.chargeId}>{charge.name} ({charge.amountMinor} {charge.currency})</option>
                  )}
                </select>
              </label>
              <label className="block text-sm">Quantity<input name="quantity" type="number" min="1" defaultValue="1" className={inputClass} required /></label>
              <label className="block text-sm">Currency<select name="currency" className={inputClass}><option>NGN</option><option>USD</option><option>EUR</option><option>GBP</option></select></label>
              <Button type="submit" disabled={saving}>Create Draft invoice</Button>
            </form>
          </CardContent>
        </Card>}
      </div>

      {canTransact && <Card>
        <CardHeader><CardTitle>Record payment</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={recordPayment} className="grid gap-3 md:grid-cols-2">
            <label className="block text-sm">Invoice ID<input name="invoiceId" className={inputClass} required /></label>
            <label className="block text-sm">Amount in minor units<input name="amountMinor" type="number" min="1" className={inputClass} required /></label>
            <label className="block text-sm">Currency<select name="currency" className={inputClass}><option>NGN</option><option>USD</option><option>EUR</option><option>GBP</option></select></label>
            <label className="block text-sm">Method<select name="method" className={inputClass}><option>CASH</option><option>CARD</option><option>BANK_TRANSFER</option><option>CHEQUE</option><option>OTHER</option></select></label>
            <label className="block text-sm">Reference<input name="reference" className={inputClass} /></label>
            <label className="block text-sm">Idempotency key<input name="idempotencyKey" className={inputClass} required /></label>
            <div className="md:col-span-2"><Button type="submit" disabled={saving}>Record payment</Button></div>
          </form>
        </CardContent>
      </Card>}

      <Card>
        <CardHeader><CardTitle>Invoices</CardTitle></CardHeader>
        <CardContent>
          {loading ? <p className="text-sm text-slate-500">Loading...</p> : invoices.length === 0 ? <p className="text-sm text-slate-500">No invoices found.</p> :
            <div className="space-y-3">
              {invoices.map((invoice) =>
                <article key={invoice.invoiceId} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><strong>{invoice.invoiceId}</strong> — {invoice.patientName}</div>
                    <span className="text-sm">{invoice.status}: {invoice.outstandingMinor} / {invoice.totalMinor} {invoice.currency}</span>
                  </div>
                  {canTransact && invoice.status === "Draft" && <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => void transitionInvoice(invoice.invoiceId, "issue")}>Issue</Button>}
                  {canTransact && ["Draft", "Issued"].includes(invoice.status) && <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => void transitionInvoice(invoice.invoiceId, "void")}>Void</Button>}
                </article>
              )}
            </div>
          }
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Payment history</CardTitle></CardHeader>
        <CardContent>
          {payments.length === 0 ? <p className="text-sm text-slate-500">No payments recorded.</p> :
            <ul className="space-y-2 text-sm">{payments.map((payment) =>
              <li key={payment.paymentId} className="rounded-lg border border-slate-200 p-3">
                <strong>{payment.paymentId}</strong> — {payment.amountMinor} {payment.currency} via {payment.method}
              </li>
            )}</ul>
          }
        </CardContent>
      </Card>
    </div>
  );
}
