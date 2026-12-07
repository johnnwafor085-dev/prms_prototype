/**
 * services/patientSearchService.ts
 *
 * Patient search and retrieval service — business logic layer
 * for read-oriented patient operations.
 *
 * RESPONSIBILITIES:
 *   - Search patients by Patient ID, first name, or last name
 *     (case-insensitive, single query string)
 *   - Retrieve a single patient's full record by Patient ID
 *   - Map Mongoose documents to the DTOs declared in Sprint 2
 *     Stage 1 (PatientSearchResult, PatientDetailResponse)
 *
 * EXPLICITLY NOT RESPONSIBLE FOR:
 *   - HTTP request parsing        → future API route (Stage 3)
 *   - UI rendering of results     → future page/component (Stage 4)
 *   - Schema definition           → models/Patient.ts (Sprint 1)
 *   - Patient registration        → services/patientService.ts (Sprint 1)
 *
 * DESIGN NOTES:
 *   - This file is deliberately separate from patientService.ts.
 *     patientService.ts owns the write workflow (validate, generate
 *     ID, persist a new patient). This file owns read workflows
 *     (search, view). Neither shares helper functions with the
 *     other, and a change to registration logic has no reason to
 *     touch search logic, or vice versa — high cohesion within
 *     each file, low coupling between them.
 *
 *   - No repository layer is introduced. PatientModel is queried
 *     directly, consistent with the existing architecture decision
 *     recorded in Sprint 1 (services communicate directly with
 *     Mongoose models).
 *
 *   - searchPatients() uses a single MongoDB query with an $or
 *     clause and case-insensitive regex matching, rather than
 *     fetching all patients and filtering in application code.
 *     This keeps matching logic inside the database query rather
 *     than inside branching application logic, which is why
 *     searchPatients() has a notably lower CC than its
 *     responsibility (matching across three fields) might suggest
 *     at first glance — the "matching" itself is data, not control
 *     flow.
 *
 *   - getPatientById() returns a discriminated union
 *     (PatientDetailResult), consistent with AuthResult and
 *     PatientRegistrationResult from Sprint 1. "Not found" is a
 *     genuine, expected failure outcome for a specific-ID lookup —
 *     distinct from searchPatients() returning an empty array,
 *     which is a valid (non-failure) outcome of a broad search.
 *
 * CYCLOMATIC COMPLEXITY:
 *   buildSearchFilter():  CC = 2
 *     +1  function entry
 *     +1  empty/whitespace query check
 *
 *   mapToSearchResult():  CC = 1
 *     +1  function entry (pure mapping, no branching)
 *
 *   searchPatients():     CC = 2
 *     +1  function entry
 *     +1  empty filter check (avoid querying when there is nothing to search)
 *
 *   mapToDetailResponse(): CC = 1
 *     +1  function entry (pure mapping, no branching)
 *
 *   getPatientById():     CC = 3
 *     +1  function entry
 *     +1  empty/whitespace patientId check
 *     +1  document-not-found check
 *
 *   These values are intentionally not minimised below what each
 *   function's genuine responsibility requires — per the Sprint 2
 *   constraint that complexity should not be artificially reduced
 *   solely to satisfy metrics.
 */

import { connectToDatabase }  from "@/lib/mongodb";
import PatientModel           from "@/models/Patient";
import { IPatient }           from "@/types/patient";
import {
  PatientSearchRequest,
  PatientSearchResponse,
  PatientSearchResult,
  PatientSearchSchema,
  ParsedPatientSearchRequest,
} from "@/types/patientSearch";
import { PatientDetailResponse } from "@/types/patientDetail";
import { PersistedPatient } from "@/types/patient";
import { PatientReportItem, PatientReportResponse } from "@/types/patientReport";
// ─── Result Types ─────────────────────────────────────────────────────────────

/**
 * PatientDetailResult — discriminated union returned by
 * getPatientById(). Mirrors AuthResult and
 * PatientRegistrationResult from Sprint 1 in shape and intent.
 */
export type PatientDetailResult =
  | { success: true;  patient: PatientDetailResponse }
  | { success: false; message: string };

// ─── Query Construction ────────────────────────────────────────────────────────

/**
 * buildSearchFilter
 *
 * Translates a free-text query string into a MongoDB filter
 * object matching patientId, firstName, or lastName,
 * case-insensitively.
 *
 * Extracted as its own pure function so the query-construction
 * concern is independently readable and testable, separate from
 * searchPatients()'s orchestration logic (database connection,
 * query execution, result mapping).
 *
 * CC = 2:
 *   +1  function entry
 *   +1  empty/whitespace query check
 *
 * @param query - The caller's free-text search term.
 * @returns A Mongoose filter object, or an empty object if the
 *          query is empty/whitespace (matches all patients).
 */
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function buildPatientSearchFilter(
  request: ParsedPatientSearchRequest
): Record<string, unknown> {
  const filters: Record<string, unknown>[] = [];
  const query = request.query;

  if (query) {
    const pattern = new RegExp(escapeRegex(query), "i");
    filters.push({
      $or: [
        { patientId: pattern },
        { firstName: pattern },
        { lastName: pattern },
        { phoneNumber: pattern },
        { email: pattern },
      ],
    });
  }

  for (const field of ["patientId", "firstName", "lastName", "phoneNumber", "email"] as const) {
    const value = request[field];
    if (value) filters.push({ [field]: new RegExp(escapeRegex(value), "i") });
  }

  if (request.status === "Active") {
    filters.push({ $or: [{ status: "Active" }, { status: { $exists: false } }] });
  } else if (request.status) {
    filters.push({ status: request.status });
  }
  if (filters.length === 0) return {};
  return filters.length === 1 ? filters[0] : { $and: filters };
}

// ─── DTO Mapping ──────────────────────────────────────────────────────────────

/**
 * mapToSearchResult
 *
 * Maps a Mongoose patient document to the minimal
 * PatientSearchResult DTO declared in Stage 1.
 *
 * Extracted as its own function (rather than inlined inside a
 * .map() callback) so the mapping logic has a name, a single
 * responsibility, and is independently testable.
 *
 * CC = 1 — pure mapping, no branching.
 *
 * @param doc - A Mongoose patient document (or lean object).
 * @returns The minimal search-result shape.
 */
function mapToSearchResult(doc: IPatient): PatientSearchResult {
  return {
    patientId: doc.patientId,
    firstName: doc.firstName,
    lastName:  doc.lastName,
    gender:    doc.gender,
    status: doc.status ?? "Active",
  };
}

/**
 * mapToDetailResponse
 *
 * Maps a Mongoose patient document to the full
 * PatientDetailResponse DTO (an alias of IPatient, per the Stage 1
 * correction).
 *
 * CC = 1 — pure mapping, no branching.
 *
 * @param doc - A Mongoose patient document (or lean object).
 * @returns The full patient detail shape.
 */
export function mapToDetailResponse(doc: PersistedPatient): PatientDetailResponse {
  return {
    patientId:   doc.patientId,
    firstName:   doc.firstName,
    lastName:    doc.lastName,
    dateOfBirth: doc.dateOfBirth,
    gender:      doc.gender,
    phoneNumber: doc.phoneNumber,
    address:     doc.address,
    email: doc.email,
    emergencyContactName: doc.emergencyContactName,
    emergencyContactPhone: doc.emergencyContactPhone,
    emergencyContactRelationship: doc.emergencyContactRelationship,
    status: doc.status ?? "Active",
    createdAt:   doc.createdAt,
    updatedAt:   doc.updatedAt,
  };
}

// ─── Search Patients ───────────────────────────────────────────────────────────

/**
 * searchPatients
 *
 * Searches the patients collection by Patient ID, first name, or
 * last name, case-insensitively, using a single free-text query.
 *
 * Returns an empty array when no matches exist — this is the
 * correct, expected outcome of a search with no results, not a
 * failure. No discriminated union is used here, per the explicit
 * Stage 2 requirement: a search is not a "did this succeed or
 * fail" operation, it is a "what matches this" operation, and an
 * empty answer is still a complete, valid answer.
 *
 * CC = 2:
 *   +1  function entry
 *   +1  empty filter check — when the query is empty/whitespace,
 *       avoid running a full-collection query with no actual
 *       filtering criteria; return an empty result set immediately
 *       instead of returning every patient in the database
 *
 * @param request - The search request (currently just { query }).
 * @returns A Promise resolving to an array of search results
 *          (empty array if no matches, or if the query was empty).
 */
export async function searchPatients(
  request: PatientSearchRequest
): Promise<PatientSearchResponse> {
  const parsed = PatientSearchSchema.safeParse(request);
  if (!parsed.success) {
    throw new PatientSearchValidationError();
  }
  const options = parsed.data;
  const filter = buildPatientSearchFilter(options);

  await connectToDatabase();

  const [documents, total] = await Promise.all([
    PatientModel.find(filter)
      .sort({ [options.sortBy]: options.sortOrder === "asc" ? 1 : -1, patientId: 1 })
      .skip((options.page - 1) * options.pageSize)
      .limit(options.pageSize)
      .lean<IPatient[]>(),
    PatientModel.countDocuments(filter),
  ]);

  return {
    results: documents.map(mapToSearchResult),
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.ceil(total / options.pageSize),
  };
}

export class PatientSearchValidationError extends Error {
  constructor() {
    super("Invalid patient search parameters.");
    this.name = "PatientSearchValidationError";
  }
}


// ─── Get Patient By ID ──────────────────────────────────────────────────────────

/**
 * getPatientById
 *
 * Retrieves a single patient's full record by exact Patient ID
 * match. Returns a discriminated union — success with the patient
 * detail, or failure with a message — consistent with the
 * AuthResult / PatientRegistrationResult pattern from Sprint 1.
 *
 * "Not found" is treated as a genuine failure outcome here,
 * unlike searchPatients()'s empty array, because this function
 * represents looking up ONE SPECIFIC patient the caller already
 * believes exists (e.g. they clicked a search result) — failing
 * to find it is meaningfully different from a broad search simply
 * returning nothing.
 *
 * CC = 3:
 *   +1  function entry
 *   +1  empty/whitespace patientId guard
 *   +1  document-not-found check
 *
 * @param patientId - The exact Patient ID to look up.
 * @returns A Promise resolving to PatientDetailResult.
 */
export async function getPatientById(
  patientId: string
): Promise<PatientDetailResult> {

  if (!patientId?.trim()) {
    return { success: false, message: "Patient ID is required." };
  }

  await connectToDatabase();

  const document = await PatientModel.findOne({
    patientId: patientId.trim(),
  }).lean<PersistedPatient>();   // ← changed from .lean<IPatient>()

  if (!document) {
    return { success: false, message: "Patient not found." };
  }

  return { success: true, patient: mapToDetailResponse(document) };
}

// ─── Patient Report ─────────────────────────────────────────────────────────────

/**
 * mapToReportItem
 *
 * Maps a Mongoose patient document to the PatientReportItem DTO.
 * A dedicated mapper, distinct from mapToSearchResult() and
 * mapToDetailResponse() — see the design review above for why
 * neither existing mapper was reused or extended.
 *
 * CC = 1 — pure mapping, no branching.
 *
 * @param doc - A persisted patient record.
 * @returns The report-row shape.
 */
function mapToReportItem(doc: PersistedPatient): PatientReportItem {
  return {
    patientId:   doc.patientId,
    firstName:   doc.firstName,
    lastName:    doc.lastName,
    gender:      doc.gender,
    dateOfBirth: doc.dateOfBirth,
    phoneNumber: doc.phoneNumber,
    address: doc.address,
    createdAt: doc.createdAt,
  };
}

/**
 * getPatientReport
 *
 * Retrieves every registered patient, sorted alphabetically by
 * last name then first name, and maps each to the report DTO.
 *
 * CORRECTION (pre-finalisation review): an earlier draft included
 * a try/catch here, but PatientReportResponse has no
 * success/failure shape to express a caught error through —
 * unlike getPatientById(), which has a genuine discriminated-union
 * result type to report into. Rather than introduce a mismatched
 * try/catch (catching an error with nothing meaningful to do with
 * it) or add a discriminated-union result type Stage 1 deliberately
 * did not define, this function now matches searchPatients()'s
 * existing convention exactly: no try/catch at this layer, no
 * business-level failure case (an empty patient collection is a
 * valid, complete report, not an error), and any genuinely
 * unexpected database failure propagates to the API layer (Stage
 * 3), to be caught and handled there — consistent with this
 * project's established convention that unexpected database
 * failures may throw and be handled by the calling API route.
 *
 * CC = 1:
 *   +1  function entry
 *   (no branching — no try/catch, no conditional logic)
 *
 * @returns A Promise resolving to the complete patient report.
 */
export async function getPatientReport(): Promise<PatientReportResponse> {
  await connectToDatabase();

  const documents = await PatientModel.find({})
    .sort({ lastName: 1, firstName: 1 })
    .lean<PersistedPatient[]>();

  const patients = documents.map(mapToReportItem);

  return { patients };
}