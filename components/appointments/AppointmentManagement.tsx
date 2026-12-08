"use client";

import { FormEvent, useCallback, useContext, useEffect, useState } from "react";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { DashboardRoleContext } from "@/components/layout/DashboardRoleContext";
import { UserRole } from "@/types";
import {
  AppointmentDoctorOption,
  AppointmentResponse,
  AppointmentStatus,
} from "@/types/appointment";
import { PatientSearchResult } from "@/types/patientSearch";

interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data?: T;
}

interface AppointmentListPayload {
  appointments: AppointmentResponse[];
}

interface DoctorListPayload {
  doctors: AppointmentDoctorOption[];
}

interface PatientSearchPayload {
  results: PatientSearchResult[];
}

interface ScheduleInput {
  appointmentDate: string;
  startTime: string;
  durationMinutes: number;
}

const STATUS_VARIANT: Record<
  AppointmentStatus,
  "success" | "warning" | "neutral" | "primary"
> = {
  Scheduled: "primary",
  Completed: "success",
  "No-show": "warning",
  Cancelled: "neutral",
};

function formatUtc(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function scheduleInputFromAppointment(
  appointment: AppointmentResponse
): ScheduleInput {
  const startsAt = new Date(appointment.startAt);
  return {
    appointmentDate: startsAt.toISOString().slice(0, 10),
    startTime: startsAt.toISOString().slice(11, 16),
    durationMinutes: appointment.durationMinutes,
  };
}

function getRoleDescription(role: UserRole): string {
  if (role === UserRole.RECEPTIONIST) {
    return "Book, reschedule, and cancel appointments for active patients.";
  }
  if (role === UserRole.DOCTOR) {
    return "Review your own appointments and record attendance outcomes.";
  }
  return "Read-only oversight of scheduled appointments.";
}

async function getApiData<T>(response: Response): Promise<T> {
  const body = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !body.success || body.data === undefined) {
    throw new Error(body.message || "The request could not be completed.");
  }
  return body.data;
}

function appointmentListUrl(date: string, status: string): string {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (status) params.set("status", status);
  return params.size > 0 ? `/api/appointments?${params.toString()}` : "/api/appointments";
}

interface AppointmentCardProps {
  appointment: AppointmentResponse;
  role: UserRole;
  onReschedule: (
    appointment: AppointmentResponse,
    schedule: ScheduleInput
  ) => Promise<void>;
  onCancel: (appointment: AppointmentResponse, reason: string) => Promise<void>;
  onStatus: (
    appointment: AppointmentResponse,
    status: "Completed" | "No-show"
  ) => Promise<void>;
}

function AppointmentCard({
  appointment,
  role,
  onReschedule,
  onCancel,
  onStatus,
}: AppointmentCardProps) {
  const [schedule, setSchedule] = useState(() =>
    scheduleInputFromAppointment(appointment)
  );
  const [cancellationReason, setCancellationReason] = useState("");
  const isReceptionist = role === UserRole.RECEPTIONIST;
  const isDoctor = role === UserRole.DOCTOR;
  const isScheduled = appointment.status === "Scheduled";

  async function submitReschedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onReschedule(appointment, schedule);
  }

  async function submitCancellation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onCancel(appointment, cancellationReason);
    setCancellationReason("");
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <p className="font-semibold text-slate-900">
              {appointment.patient.displayName}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-500">
              Patient ID: {appointment.patient.patientId}
            </p>
          </div>
          <Badge variant={STATUS_VARIANT[appointment.status]} dot>
            {appointment.status}
          </Badge>
        </div>

        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Doctor
            </dt>
            <dd className="mt-1 font-medium text-slate-800">
              {appointment.doctorName}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Appointment time (UTC)
            </dt>
            <dd className="mt-1 font-medium text-slate-800">
              {formatUtc(appointment.startAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Ends (UTC)
            </dt>
            <dd className="mt-1 font-medium text-slate-800">
              {formatUtc(appointment.endAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Duration
            </dt>
            <dd className="mt-1 font-medium text-slate-800">
              {appointment.durationMinutes} minutes
            </dd>
          </div>
        </dl>

        {appointment.history.length > 0 && (
          <details className="rounded-lg border border-slate-200 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
              Appointment audit history ({appointment.history.length})
            </summary>
            <ol className="mt-3 space-y-3">
              {appointment.history.map((entry, index) => (
                <li
                  className="border-l-2 border-slate-200 pl-3 text-sm text-slate-700"
                  key={`${entry.type}-${entry.timestamp}-${index}`}
                >
                  <p className="font-medium">
                    {entry.type === "RESCHEDULED" ? "Rescheduled" : "Cancelled"} by{" "}
                    {entry.actorName} · {formatUtc(entry.timestamp)}
                  </p>
                  <p className="mt-1">
                    Previous: {formatUtc(entry.previous.startAt)} (
                    {entry.previous.durationMinutes} min, {entry.previous.status})
                  </p>
                  <p>
                    New: {formatUtc(entry.next.startAt)} ({entry.next.durationMinutes}{" "}
                    min, {entry.next.status})
                  </p>
                  {entry.cancellationReason && (
                    <p className="mt-1">
                      Reason: {entry.cancellationReason}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}

        {isReceptionist && isScheduled && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 lg:grid-cols-2">
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
                Reschedule
              </summary>
              <form className="mt-3 space-y-3" onSubmit={submitReschedule}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input
                    label="New date (UTC)"
                    type="date"
                    required
                    value={schedule.appointmentDate}
                    onChange={(event) =>
                      setSchedule({ ...schedule, appointmentDate: event.target.value })
                    }
                  />
                  <Input
                    label="New start time (UTC)"
                    type="time"
                    required
                    value={schedule.startTime}
                    onChange={(event) =>
                      setSchedule({ ...schedule, startTime: event.target.value })
                    }
                  />
                  <Input
                    label="Duration (minutes)"
                    type="number"
                    min={5}
                    max={480}
                    step={5}
                    required
                    value={schedule.durationMinutes}
                    onChange={(event) =>
                      setSchedule({
                        ...schedule,
                        durationMinutes: Number(event.target.value),
                      })
                    }
                  />
                </div>
                <Button type="submit" variant="outline" size="sm">
                  Save new time
                </Button>
              </form>
            </details>
            <form className="space-y-3" onSubmit={submitCancellation}>
              <Input
                label="Cancellation reason"
                required
                maxLength={1_000}
                value={cancellationReason}
                onChange={(event) => setCancellationReason(event.target.value)}
              />
              <Button type="submit" variant="danger" size="sm">
                Cancel appointment
              </Button>
            </form>
          </div>
        )}

        {isDoctor && isScheduled && (
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <Button
              size="sm"
              onClick={() => onStatus(appointment, "Completed")}
            >
              Mark completed
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onStatus(appointment, "No-show")}
            >
              Mark no-show
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function AppointmentManagement() {
  const role = useContext(DashboardRoleContext) ?? UserRole.RECEPTIONIST;
  const [appointments, setAppointments] = useState<AppointmentResponse[]>([]);
  const [doctors, setDoctors] = useState<AppointmentDoctorOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [patientQuery, setPatientQuery] = useState("");
  const [patientResults, setPatientResults] = useState<PatientSearchResult[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientSearchResult | null>(
    null
  );
  const [patientSearchError, setPatientSearchError] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [appointmentDate, setAppointmentDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [startTime, setStartTime] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(30);

  const loadAppointments = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const data = await getApiData<AppointmentListPayload>(
        await fetch(appointmentListUrl(filterDate, filterStatus))
      );
      setAppointments(data.appointments);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to retrieve appointments."
      );
      setAppointments([]);
    } finally {
      setIsLoading(false);
    }
  }, [filterDate, filterStatus]);

  useEffect(() => {
    let active = true;
    void fetch(appointmentListUrl(filterDate, filterStatus))
      .then(getApiData<AppointmentListPayload>)
      .then((data) => {
        if (active) {
          setAppointments(data.appointments);
          setError("");
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Unable to retrieve appointments."
          );
          setAppointments([]);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filterDate, filterStatus]);

  useEffect(() => {
    if (role !== UserRole.RECEPTIONIST) return;
    let active = true;
    void fetch("/api/appointments/doctors")
      .then(getApiData<DoctorListPayload>)
      .then((data) => {
        if (active) setDoctors(data.doctors);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Unable to retrieve Doctor options."
          );
        }
      });
    return () => {
      active = false;
    };
  }, [role]);

  async function runMutation(
    url: string,
    method: "POST" | "PATCH",
    body: unknown
  ): Promise<void> {
    setIsSaving(true);
    setError("");
    try {
      await getApiData(
        await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      );
      await loadAppointments();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The appointment change could not be saved."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function searchPatients(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPatientSearchError("");
    setSelectedPatient(null);
    try {
      const params = new URLSearchParams({
        query: patientQuery,
        status: "Active",
        pageSize: "20",
      });
      const data = await getApiData<PatientSearchPayload>(
        await fetch(`/api/patients/search?${params.toString()}`)
      );
      setPatientResults(data.results);
      if (data.results.length === 0) {
        setPatientSearchError("No active patients matched that search.");
      }
    } catch (requestError) {
      setPatientSearchError(
        requestError instanceof Error
          ? requestError.message
          : "Patient search failed."
      );
    }
  }

  async function createScheduledAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPatient) {
      setError("Search for and select an active patient before booking.");
      return;
    }
    await runMutation("/api/appointments", "POST", {
      patientId: selectedPatient.patientId,
      doctorId,
      appointmentDate,
      startTime,
      durationMinutes,
    });
  }

  async function changeStatus(
    appointment: AppointmentResponse,
    status: "Completed" | "No-show"
  ) {
    await runMutation(
      `/api/appointments/${appointment.appointmentId}/status`,
      "PATCH",
      { expectedRevision: appointment.revision, status }
    );
  }

  async function reschedule(
    appointment: AppointmentResponse,
    schedule: ScheduleInput
  ) {
    await runMutation(
      `/api/appointments/${appointment.appointmentId}/reschedule`,
      "PATCH",
      { ...schedule, expectedRevision: appointment.revision }
    );
  }

  async function cancel(appointment: AppointmentResponse, reason: string) {
    await runMutation(
      `/api/appointments/${appointment.appointmentId}/cancel`,
      "PATCH",
      {
        expectedRevision: appointment.revision,
        cancellationReason: reason,
      }
    );
  }

  const roleDescription = getRoleDescription(role);

  return (
    <div className="animate-fade-in-up space-y-6">
      <header className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Appointment Management
        </h1>
        <p className="mt-1 text-sm text-slate-600">{roleDescription} All times are UTC.</p>
      </header>

      {error && (
        <Alert variant="error" title="Appointment request failed">
          {error}
        </Alert>
      )}

      {role === UserRole.RECEPTIONIST && (
        <Card>
          <CardContent className="space-y-5 p-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Schedule an appointment
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Select an active patient and Doctor. Date and time fields use UTC.
              </p>
            </div>

            <form
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={searchPatients}
              aria-label="Find active patient"
            >
              <div className="flex-1">
                <Input
                  label="Search patients"
                  value={patientQuery}
                  onChange={(event) => setPatientQuery(event.target.value)}
                  placeholder="Patient ID or name"
                  required
                />
              </div>
              <Button type="submit" variant="outline">
                Find patients
              </Button>
            </form>

            {patientSearchError && (
              <p className="text-sm text-red-700" role="alert">
                {patientSearchError}
              </p>
            )}
            {patientResults.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-700">
                  Select a patient
                </legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {patientResults.map((patient) => (
                    <button
                      type="button"
                      key={patient.patientId}
                      aria-pressed={selectedPatient?.patientId === patient.patientId}
                      onClick={() => setSelectedPatient(patient)}
                      className={[
                        "rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600",
                        selectedPatient?.patientId === patient.patientId
                          ? "border-blue-700 bg-blue-50 text-blue-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                      ].join(" ")}
                    >
                      <span className="block font-medium">
                        {patient.firstName} {patient.lastName}
                      </span>
                      <span className="mt-0.5 block text-xs">
                        {patient.patientId} · {patient.status}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {selectedPatient && (
              <p className="text-sm text-emerald-800" role="status">
                Selected: {selectedPatient.firstName} {selectedPatient.lastName} (
                {selectedPatient.patientId})
              </p>
            )}

            <form
              className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={createScheduledAppointment}
              aria-label="Create appointment"
            >
              <Select
                label="Assigned Doctor"
                value={doctorId}
                onChange={(event) => setDoctorId(event.target.value)}
                placeholder="Select Doctor"
                options={doctors.map((doctor) => ({
                  value: doctor.id,
                  label: doctor.username,
                }))}
                required
              />
              <Input
                label="Appointment date (UTC)"
                type="date"
                value={appointmentDate}
                onChange={(event) => setAppointmentDate(event.target.value)}
                required
              />
              <Input
                label="Start time (UTC)"
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                required
              />
              <Input
                label="Duration (minutes)"
                type="number"
                min={5}
                max={480}
                step={5}
                value={durationMinutes}
                onChange={(event) => setDurationMinutes(Number(event.target.value))}
                required
              />
              <div className="sm:col-span-2 lg:col-span-4">
                <Button
                  type="submit"
                  isLoading={isSaving}
                  disabled={!selectedPatient || !doctorId}
                >
                  Create appointment
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Input
            label="Filter by date (UTC)"
            type="date"
            value={filterDate}
            onChange={(event) => {
              setIsLoading(true);
              setFilterDate(event.target.value);
            }}
          />
          <Select
            label="Filter by status"
            value={filterStatus}
            onChange={(event) => {
              setIsLoading(true);
              setFilterStatus(event.target.value);
            }}
            placeholder="All statuses"
            options={[
              { value: "Scheduled", label: "Scheduled" },
              { value: "Completed", label: "Completed" },
              { value: "No-show", label: "No-show" },
              { value: "Cancelled", label: "Cancelled" },
            ]}
          />
        </CardContent>
      </Card>

      <section aria-labelledby="appointment-list-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2
            id="appointment-list-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Appointments
          </h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAppointments()}
            isLoading={isLoading}
          >
            Refresh
          </Button>
        </div>

        {isLoading ? (
          <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">
            Loading appointments…
          </p>
        ) : appointments.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
            <h3 className="font-semibold text-slate-900">No appointments found</h3>
            <p className="mt-1 text-sm text-slate-600">
              Adjust the filters or schedule an appointment to get started.
            </p>
          </div>
        ) : (
          appointments.map((appointment) => (
            <AppointmentCard
              key={`${appointment.appointmentId}-${appointment.revision}`}
              appointment={appointment}
              role={role}
              onReschedule={reschedule}
              onCancel={cancel}
              onStatus={changeStatus}
            />
          ))
        )}
      </section>
    </div>
  );
}
