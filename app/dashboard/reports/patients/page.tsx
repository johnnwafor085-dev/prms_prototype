/**
 * app/dashboard/reports/patients/page.tsx
 *
 * Administrative Patient Report page — Client Component.
 * Fetches the full listing from GET /api/patients/report and
 * provides client-side filtering, pagination, CSV export, print view,
 * and responsive table/card rendering.
 */

"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
import SearchInput from "@/components/ui/SearchInput";
import Pagination from "@/components/ui/Pagination";
import { Card, CardContent } from "@/components/ui/Card";
import { TableSkeleton } from "@/components/ui/Skeleton";
import {
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@/components/ui/Table";
import { PatientReportItem } from "@/types/patientReport";

type ReportState = "loading" | "error" | "empty" | "populated";

const PAGE_SIZE = 10;

const GENDER_BADGE_VARIANT: Record<string, "primary" | "teal" | "neutral"> = {
  Male: "primary",
  Female: "teal",
  Other: "neutral",
};

function getReportState(
  isLoading: boolean,
  error: string,
  hasFetched: boolean,
  patientCount: number
): ReportState {
  if (isLoading) return "loading";
  if (error) return "error";
  if (hasFetched && patientCount === 0) return "empty";
  return "populated";
}

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function exportPatientsToCsv(patients: PatientReportItem[]): void {
  const headers = [
    "Patient ID",
    "First Name",
    "Last Name",
    "Gender",
    "Date of Birth",
    "Phone Number",
    "Address",
    "Registration Date",
  ];

  const rows = patients.map((p) =>
    [
      p.patientId,
      p.firstName,
      p.lastName,
      p.gender,
      new Date(p.dateOfBirth).toISOString().split("T")[0],
      p.phoneNumber,
      p.address,
      new Date(p.createdAt).toISOString().split("T")[0],
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  const csvContent = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute(
    "download",
    `prms-patient-report-${new Date().toISOString().split("T")[0]}.csv`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function PatientReportPage() {
  const router = useRouter();

  const [patients, setPatients] = useState<PatientReportItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [hasFetched, setHasFetched] = useState<boolean>(false);
  const [filterQuery, setFilterQuery] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);

  async function retryFetch(): Promise<void> {
    setIsLoading(true);
    setError("");

    try {
      const response = await fetch("/api/patients/report");
      const data = await response.json();

      if (!response.ok) {
        setError(data.message ?? "Unable to load patient report.");
        return;
      }

      setPatients(data.data.patients);
      setHasFetched(true);
    } catch {
      setError(
        "Unable to connect. Please check your connection and try again."
      );
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function fetchInitial() {
      try {
        const response = await fetch("/api/patients/report");
        const data = await response.json();
        if (!active) return;

        if (!response.ok) {
          setError(data.message ?? "Unable to load patient report.");
          return;
        }

        setPatients(data.data.patients);
        setHasFetched(true);
      } catch {
        if (!active) return;
        setError(
          "Unable to connect. Please check your connection and try again."
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }

    fetchInitial();
    return () => {
      active = false;
    };
  }, []);

  const filteredPatients = useMemo(() => {
    const term = filterQuery.trim().toLowerCase();
    if (!term) return patients;

    return patients.filter((p) => {
      const fullName = `${p.firstName} ${p.lastName}`.toLowerCase();
      return (
        p.patientId.toLowerCase().includes(term) ||
        fullName.includes(term) ||
        p.phoneNumber.toLowerCase().includes(term)
      );
    });
  }, [patients, filterQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedPatients = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredPatients.slice(start, start + PAGE_SIZE);
  }, [filteredPatients, safePage]);

  const reportState = getReportState(
    isLoading,
    error,
    hasFetched,
    patients.length
  );

  return (
    <div className="animate-fade-in-up space-y-6">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Administrative Patient Report
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Complete directory of all registered patients, sorted
            alphabetically by surname.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          {reportState === "populated" && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => exportPatientsToCsv(filteredPatients)}
              >
                Export CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                Print Report
              </Button>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => router.push("/dashboard")}
          >
            Back to Dashboard
          </Button>
        </div>
      </div>

      {reportState === "loading" && <TableSkeleton rows={6} columns={6} />}

      {reportState === "error" && (
        <div className="space-y-4">
          <Alert variant="error" title="Report unavailable">
            {error}
          </Alert>
          <Button variant="outline" onClick={retryFetch}>
            Retry
          </Button>
        </div>
      )}

      {reportState === "empty" && (
        <EmptyState
          title="No patient records found"
          description="The patient registry is currently empty. New patient registrations will appear here."
          action={
            <Link
              href="/dashboard/patients/register"
              className="inline-flex h-9 items-center rounded-lg bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800"
            >
              Register Patient
            </Link>
          }
        />
      )}

      {reportState === "populated" && (
        <div className="space-y-4">
          {/* Summary & Filter Bar */}
          <div className="no-print flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <span>Total Registered:</span>
              <Badge variant="primary" dot>
                <span className="tabular-nums font-semibold">
                  {patients.length}
                </span>
              </Badge>
              {filterQuery.trim() && (
                <span className="text-xs text-slate-500">
                  ({filteredPatients.length} matching filter)
                </span>
              )}
            </div>

            <div className="w-full sm:w-80">
              <SearchInput
                id="report-filter"
                name="reportFilter"
                placeholder="Filter by ID, name, or phone..."
                value={filterQuery}
                onChange={(e) => {
                  setFilterQuery(e.target.value);
                  setCurrentPage(1);
                }}
                onClear={() => {
                  setFilterQuery("");
                  setCurrentPage(1);
                }}
              />
            </div>
          </div>

          {filteredPatients.length === 0 ? (
            <EmptyState
              title="No records match your filter"
              description={`No patients in the report matched "${filterQuery}".`}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilterQuery("");
                    setCurrentPage(1);
                  }}
                >
                  Clear filter
                </Button>
              }
            />
          ) : (
            <>
              {/* Desktop / Tablet Table */}
              <TableContainer className="hidden md:block">
                <Table>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>Patient ID</TableHeaderCell>
                      <TableHeaderCell>Full Name</TableHeaderCell>
                      <TableHeaderCell>Gender</TableHeaderCell>
                      <TableHeaderCell>Date of Birth</TableHeaderCell>
                      <TableHeaderCell>Phone Number</TableHeaderCell>
                      <TableHeaderCell>Address</TableHeaderCell>
                      <TableHeaderCell>Registered</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <TableBody>
                    {paginatedPatients.map((patient) => (
                      <TableRow key={patient.patientId}>
                        <TableCell className="font-mono font-medium">
                          <Link
                            href={`/dashboard/patients/${patient.patientId}`}
                            className="text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                          >
                            {patient.patientId}
                          </Link>
                        </TableCell>
                        <TableCell className="font-medium text-slate-900">
                          {patient.firstName} {patient.lastName}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              GENDER_BADGE_VARIANT[patient.gender] ?? "neutral"
                            }
                          >
                            {patient.gender}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {new Date(patient.dateOfBirth).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {patient.phoneNumber}
                        </TableCell>
                        <TableCell className="max-w-xs truncate">
                          {patient.address}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-500">
                          {new Date(patient.createdAt).toLocaleDateString()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <Pagination
                  currentPage={safePage}
                  totalItems={filteredPatients.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCurrentPage}
                />
              </TableContainer>

              {/* Mobile Card List */}
              <div className="space-y-3 md:hidden">
                {paginatedPatients.map((patient) => (
                  <Card key={patient.patientId}>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {patient.firstName} {patient.lastName}
                          </p>
                          <Link
                            href={`/dashboard/patients/${patient.patientId}`}
                            className="font-mono text-xs font-medium text-blue-700 hover:underline"
                          >
                            {patient.patientId}
                          </Link>
                        </div>
                        <Badge
                          variant={
                            GENDER_BADGE_VARIANT[patient.gender] ?? "neutral"
                          }
                        >
                          {patient.gender}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-xs">
                        <div>
                          <span className="text-slate-500">DOB: </span>
                          <span className="text-slate-800">
                            {new Date(patient.dateOfBirth).toLocaleDateString()}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Phone: </span>
                          <span className="text-slate-800">
                            {patient.phoneNumber}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-slate-500">Address: </span>
                          <span className="text-slate-800">
                            {patient.address}
                          </span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}

                <Card className="overflow-hidden">
                  <Pagination
                    currentPage={safePage}
                    totalItems={filteredPatients.length}
                    pageSize={PAGE_SIZE}
                    onPageChange={setCurrentPage}
                  />
                </Card>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
