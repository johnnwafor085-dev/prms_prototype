"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import { UserRole } from "@/types";
import {
  DepartmentResponse,
  HospitalSettings,
  StaffProfileResponse,
} from "@/types/staff";

interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data?: T;
}

interface AdminData {
  departments: DepartmentResponse[];
  staff: StaffProfileResponse[];
  settings: HospitalSettings | null;
}

const EMPTY_SETTINGS: HospitalSettings = {
  name: "",
  address: "",
  phone: "",
  contactEmail: "",
  timezone: "UTC",
  operatingHours: "",
};

const ROLES = [
  UserRole.ADMIN,
  UserRole.DOCTOR,
  UserRole.RECEPTIONIST,
  UserRole.PHARMACIST,
  UserRole.LABORATORY_TECHNICIAN,
];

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

function toSettings(data: AdminData["settings"]): HospitalSettings {
  return data ?? EMPTY_SETTINGS;
}

export default function AdminConsole() {
  const [data, setData] = useState<AdminData>({
    departments: [],
    staff: [],
    settings: null,
  });
  const [settings, setSettings] = useState(EMPTY_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [departments, staff, settingsData] = await Promise.all([
        apiRequest<{ departments: DepartmentResponse[] }>("/api/admin/departments"),
        apiRequest<{ staff: StaffProfileResponse[] }>("/api/admin/staff"),
        apiRequest<{ settings: HospitalSettings | null }>("/api/admin/settings"),
      ]);
      setData({
        departments: departments.departments,
        staff: staff.staff,
        settings: settingsData.settings,
      });
      setSettings(toSettings(settingsData.settings));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load administration data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function submitDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/admin/departments", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          description: String(form.get("description") ?? ""),
        }),
      });
      formElement.reset();
      setNotice("Department created.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create department.");
    } finally {
      setSaving(false);
    }
  }

  async function submitStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const createAccount = form.get("createAccount") === "on";
    const body: Record<string, unknown> = {
      employeeId: String(form.get("employeeId") ?? ""),
      fullName: String(form.get("fullName") ?? ""),
      jobTitle: String(form.get("jobTitle") ?? ""),
      phone: String(form.get("phone") ?? ""),
      departmentId: String(form.get("departmentId") ?? "") || undefined,
    };
    if (createAccount) {
      body.account = {
        username: String(form.get("username") ?? ""),
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
        role: String(form.get("role") ?? ""),
      };
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/admin/staff", {
        method: "POST",
        body: JSON.stringify(body),
      });
      formElement.reset();
      setNotice("Staff profile created.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create staff profile.");
    } finally {
      setSaving(false);
    }
  }

  async function updateStaffStatus(staff: StaffProfileResponse) {
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/admin/staff/${staff.staffId}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !staff.isActive }),
      });
      setNotice("Staff profile status updated.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update staff profile.");
    } finally {
      setSaving(false);
    }
  }

  async function updateAccount(
    event: FormEvent<HTMLFormElement>,
    staff: StaffProfileResponse
  ) {
    event.preventDefault();
    if (!staff.account) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/admin/staff/${staff.staffId}/account`, {
        method: "PATCH",
        body: JSON.stringify({
          role: String(form.get("role") ?? ""),
          isActive: form.get("isActive") === "on",
        }),
      });
      setNotice("Account permissions updated.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update account.");
    } finally {
      setSaving(false);
    }
  }

  async function createStaffAccount(
    event: FormEvent<HTMLFormElement>,
    staff: StaffProfileResponse
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/api/admin/staff/${staff.staffId}/account`, {
        method: "POST",
        body: JSON.stringify({
          username: String(form.get("username") ?? ""),
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
          role: String(form.get("role") ?? ""),
        }),
      });
      formElement.reset();
      setNotice("Login account created.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create login account.");
    } finally {
      setSaving(false);
    }
  }

  async function submitSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setNotice("Hospital settings saved.");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save hospital settings.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p role="status" className="text-sm text-slate-600">Loading administration data…</p>;
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Hospital Administration</h1>
        <p className="mt-1 text-sm text-slate-600">
          Maintain staff profiles, role-based accounts, departments, and hospital contact settings.
        </p>
      </header>
      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Departments</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {data.departments.length === 0 ? (
              <p className="text-sm text-slate-500">No departments configured.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.departments.map((department) => (
                  <li key={department.departmentId} className="flex items-center justify-between py-2 text-sm">
                    <span>{department.name}{department.description ? ` — ${department.description}` : ""}</span>
                    <span className="text-xs text-slate-500">{department.isActive ? "Active" : "Inactive"}</span>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={submitDepartment} className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <label className="text-sm font-medium">Department name
                <input className={FIELD_CLASS} name="name" required maxLength={100} />
              </label>
              <label className="text-sm font-medium">Description
                <input className={FIELD_CLASS} name="description" maxLength={500} />
              </label>
              <div className="sm:col-span-2"><Button type="submit" size="sm" isLoading={saving}>Add department</Button></div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Hospital Settings</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={submitSettings} className="grid gap-3 sm:grid-cols-2">
              {([
                ["name", "Hospital display name"],
                ["address", "Address"],
                ["phone", "Contact phone"],
                ["contactEmail", "Contact email"],
                ["timezone", "IANA timezone"],
                ["operatingHours", "Operating hours"],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-sm font-medium">
                  {label}
                  <input
                    className={FIELD_CLASS}
                    type={field === "contactEmail" ? "email" : "text"}
                    required
                    maxLength={field === "address" || field === "operatingHours" ? 500 : 160}
                    value={settings[field]}
                    onChange={(event) => setSettings({ ...settings, [field]: event.target.value })}
                  />
                </label>
              ))}
              <p className="text-xs text-slate-500 sm:col-span-2">
                Appointment times remain stored and displayed in UTC; this timezone is hospital profile information.
              </p>
              <div className="sm:col-span-2"><Button type="submit" size="sm" isLoading={saving}>Save settings</Button></div>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Staff and Accounts</CardTitle></CardHeader>
        <CardContent className="space-y-5">
          <form onSubmit={submitStaff} className="grid gap-3 border-b border-slate-100 pb-5 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-medium">Employee ID
              <input className={FIELD_CLASS} name="employeeId" required maxLength={40} />
            </label>
            <label className="text-sm font-medium">Full name
              <input className={FIELD_CLASS} name="fullName" required maxLength={120} />
            </label>
            <label className="text-sm font-medium">Job title
              <input className={FIELD_CLASS} name="jobTitle" required maxLength={100} />
            </label>
            <label className="text-sm font-medium">Phone
              <input className={FIELD_CLASS} name="phone" maxLength={40} />
            </label>
            <label className="text-sm font-medium">Department
              <select className={FIELD_CLASS} name="departmentId" defaultValue="">
                <option value="">No department</option>
                {data.departments.filter((department) => department.isActive).map((department) => (
                  <option key={department.departmentId} value={department.departmentId}>{department.name}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
              <input name="createAccount" type="checkbox" className="h-4 w-4" />
              Create linked login account
            </label>
            <label className="text-sm font-medium">Username
              <input className={FIELD_CLASS} name="username" maxLength={80} />
            </label>
            <label className="text-sm font-medium">Account email
              <input className={FIELD_CLASS} name="email" type="email" maxLength={254} />
            </label>
            <label className="text-sm font-medium">Initial password (12+ characters)
              <input className={FIELD_CLASS} name="password" type="password" minLength={12} maxLength={128} />
            </label>
            <label className="text-sm font-medium">Account role
              <select className={FIELD_CLASS} name="role" defaultValue={UserRole.DOCTOR}>
                {ROLES.map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}
              </select>
            </label>
            <div className="self-end"><Button type="submit" size="sm" isLoading={saving}>Add staff</Button></div>
          </form>

          {data.staff.length === 0 ? (
            <p className="text-sm text-slate-500">No staff profiles registered.</p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {data.staff.map((staff) => (
                <article key={staff.staffId} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-slate-900">{staff.fullName}</h3>
                      <p className="mt-1 text-sm text-slate-600">{staff.jobTitle} · {staff.employeeId}</p>
                      <p className="text-xs text-slate-500">{staff.department?.name ?? "No department"}{staff.phone ? ` · ${staff.phone}` : ""}</p>
                    </div>
                    <Button type="button" size="sm" variant="outline" isLoading={saving} onClick={() => void updateStaffStatus(staff)}>
                      {staff.isActive ? "Deactivate profile" : "Activate profile"}
                    </Button>
                  </div>
                  {staff.account ? (
                    <form onSubmit={(event) => void updateAccount(event, staff)} className="mt-4 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-[1fr_auto]">
                      <label className="text-xs font-medium text-slate-600">
                        {staff.account.email}
                        <select className={FIELD_CLASS} name="role" defaultValue={staff.account.role}>
                          {ROLES.map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}
                        </select>
                      </label>
                      <div className="flex items-end gap-3">
                        <label className="flex items-center gap-1 pb-2 text-xs">
                          <input name="isActive" type="checkbox" defaultChecked={staff.account.isActive} />
                          Account active
                        </label>
                        <Button type="submit" size="sm" variant="outline" isLoading={saving}>Save account</Button>
                      </div>
                    </form>
                  ) : (
                    <form
                      onSubmit={(event) => void createStaffAccount(event, staff)}
                      className="mt-4 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2"
                    >
                      <p className="text-xs text-slate-500 sm:col-span-2">No login account linked.</p>
                      <label className="text-xs font-medium text-slate-600">Username
                        <input className={FIELD_CLASS} name="username" required maxLength={80} />
                      </label>
                      <label className="text-xs font-medium text-slate-600">Email
                        <input className={FIELD_CLASS} name="email" type="email" required maxLength={254} />
                      </label>
                      <label className="text-xs font-medium text-slate-600">Initial password (12+ characters)
                        <input className={FIELD_CLASS} name="password" type="password" required minLength={12} maxLength={128} />
                      </label>
                      <label className="text-xs font-medium text-slate-600">Account role
                        <select className={FIELD_CLASS} name="role" defaultValue={UserRole.DOCTOR}>
                          {ROLES.map((role) => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}
                        </select>
                      </label>
                      <div className="sm:col-span-2">
                        <Button type="submit" size="sm" variant="outline" isLoading={saving} disabled={!staff.isActive}>
                          Create login account
                        </Button>
                      </div>
                    </form>
                  )}
                </article>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
