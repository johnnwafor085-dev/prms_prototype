/**
 * app/dashboard/patients/page.tsx
 *
 * Patient Search page — Client Component.
 * Preserves GET /api/patients/search?query=... contract while
 * delivering modern search UX, loading skeletons, empty states,
 * and responsive desktop table + mobile card views.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import SearchInput from "@/components/ui/SearchInput";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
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
import { PatientSearchResult } from "@/types/patientSearch";
import Pagination from "@/components/ui/Pagination";

const GENDER_BADGE_VARIANT: Record<string, "primary" | "teal" | "neutral"> = {
  Male: "primary",
  Female: "teal",
  Other: "neutral",
};

type SearchViewState = "loading" | "error" | "idle" | "empty" | "populated";

function getSearchViewState(
  isLoading: boolean,
  error: string,
  hasSearched: boolean,
  resultCount: number
): SearchViewState {
  if (isLoading) return "loading";
  if (error) return "error";
  if (!hasSearched) return "idle";
  if (resultCount === 0) return "empty";
  return "populated";
}

export default function PatientSearchPage() {
  const router = useRouter();

  const [query, setQuery] = useState<string>("");
  const [results, setResults] = useState<PatientSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [filters, setFilters] = useState({
    firstName: "",
    lastName: "",
    phoneNumber: "",
    email: "",
    status: "",
    sortBy: "lastName",
    sortOrder: "asc",
  });

  async function loadResults(pageNumber: number): Promise<void> {
    setIsLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({ query, page: String(pageNumber), pageSize: String(pageSize) });
      for (const [key, value] of Object.entries(filters)) {
        if (value) params.set(key, value);
      }
      const response = await fetch(`/api/patients/search?${params.toString()}`);
      const data = await response.json();

      if (!response.ok) {
        setError(data.message ?? "Search failed. Please try again.");
        setResults([]);
        return;
      }

      setResults(data.data.results);
      setTotal(data.data.total);
      setPage(pageNumber);
      setHasSearched(true);
    } catch {
      setError(
        "Unable to connect. Please check your connection and try again."
      );
      setResults([]);
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSearch(
    event: React.FormEvent<HTMLFormElement>
  ): Promise<void> {
    event.preventDefault();
    await loadResults(1);
  }

  function handleReset(): void {
    setQuery("");
    setResults([]);
    setTotal(0);
    setPage(1);
    setFilters({
      firstName: "",
      lastName: "",
      phoneNumber: "",
      email: "",
      status: "",
      sortBy: "lastName",
      sortOrder: "asc",
    });
    setError("");
    setHasSearched(false);
  }

  const viewState = getSearchViewState(
    isLoading,
    error,
    hasSearched,
    results.length
  );

  return (
    <div className="animate-fade-in-up space-y-6">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Patient Search
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Locate patient records by Patient ID, first name, or last name.
          </p>
        </div>
      </div>

      {/* Search Form */}
      <Card>
        <CardContent className="p-5">
          <form
            onSubmit={handleSearch}
            className="flex flex-col gap-3"
            aria-label="Patient search form"
          >
            <div className="flex-1">
              <SearchInput
                label="Search registry"
                name="query"
                placeholder="Enter Patient ID (e.g. PAT-...) or patient name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onClear={handleReset}
              />
            </div>
            <div className="flex gap-2.5">
              <Button
                type="submit"
                isLoading={isLoading}
                className="flex-1 sm:flex-none"
              >
                Search
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleReset}
                className="flex-1 sm:flex-none"
              >
                Reset
              </Button>
            </div>
            <div className="grid w-full grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
              <Input label="First name" name="firstName" value={filters.firstName} onChange={(event) => setFilters({ ...filters, firstName: event.target.value })} />
              <Input label="Last name" name="lastName" value={filters.lastName} onChange={(event) => setFilters({ ...filters, lastName: event.target.value })} />
              <Input label="Phone number" name="phoneNumber" type="tel" value={filters.phoneNumber} onChange={(event) => setFilters({ ...filters, phoneNumber: event.target.value })} />
              <Input label="Email address" name="email" type="email" value={filters.email} onChange={(event) => setFilters({ ...filters, email: event.target.value })} />
              <Select label="Status" name="status" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })} placeholder="All statuses" options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]} />
              <Select label="Sort by" name="sortBy" value={filters.sortBy} onChange={(event) => setFilters({ ...filters, sortBy: event.target.value })} options={[{ value: "lastName", label: "Last name" }, { value: "firstName", label: "First name" }, { value: "patientId", label: "Patient ID" }, { value: "status", label: "Status" }]} />
              <Select label="Sort order" name="sortOrder" value={filters.sortOrder} onChange={(event) => setFilters({ ...filters, sortOrder: event.target.value })} options={[{ value: "asc", label: "Ascending" }, { value: "desc", label: "Descending" }]} />
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Loading State */}
      {viewState === "loading" && <TableSkeleton rows={4} columns={5} />}

      {/* Error State */}
      {viewState === "error" && (
        <Alert variant="error" title="Search error">
          {error}
        </Alert>
      )}

      {/* Initial Idle Prompt */}
      {viewState === "idle" && (
        <EmptyState
          title="Search the patient registry"
          description="Enter a Patient ID, first name, or last name above to view matching patient records."
          icon={
            <svg
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.75}
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z"
              />
            </svg>
          }
        />
      )}

      {/* Empty Search Result */}
      {viewState === "empty" && (
        <EmptyState
          title="No matching patients found"
          description={`No patient records matched "${query}". Check the spelling or try searching by Patient ID.`}
          action={
            <Button variant="outline" size="sm" onClick={handleReset}>
              Clear search
            </Button>
          }
        />
      )}

      {/* Populated Results */}
      {viewState === "populated" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-600">
              Found{" "}
              <span className="font-semibold text-slate-900">
                {total}
              </span>{" "}
              {total === 1 ? "patient" : "patients"}
            </p>
          </div>

          {/* Desktop / Tablet Table */}
          <TableContainer className="hidden sm:block">
            <Table>
              <TableHead>
                <tr>
                  <TableHeaderCell>Patient ID</TableHeaderCell>
                  <TableHeaderCell>Patient Name</TableHeaderCell>
                  <TableHeaderCell>Gender</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell className="text-right">
                    Actions
                  </TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {results.map((patient) => (
                  <TableRow key={patient.patientId}>
                    <TableCell className="font-mono font-medium text-slate-900">
                      {patient.patientId}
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
                    <TableCell>
                      <Badge variant={patient.status === "Inactive" ? "warning" : "success"} dot>
                        {patient.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          router.push(
                            `/dashboard/patients/${patient.patientId}`
                          )
                        }
                      >
                        View Record
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          {/* Mobile Card List */}
          <div className="space-y-3 sm:hidden">
            {results.map((patient) => (
              <Card key={patient.patientId}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {patient.firstName} {patient.lastName}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-500">
                        {patient.patientId}
                      </span>
                      <Badge
                        variant={
                          GENDER_BADGE_VARIANT[patient.gender] ?? "neutral"
                        }
                      >
                        {patient.gender}
                      </Badge>
                      <Badge variant={patient.status === "Inactive" ? "warning" : "success"} dot>
                        {patient.status}
                      </Badge>
                    </div>
                  </div>
                  <Link
                    href={`/dashboard/patients/${patient.patientId}`}
                    className="inline-flex h-9 shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    View
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
          <Pagination
            currentPage={page}
            totalItems={total}
            pageSize={pageSize}
            onPageChange={loadResults}
          />
        </div>
      )}
    </div>
  );
}
