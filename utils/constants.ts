/**
 * utils/constants.ts
 *
 * Application-wide constants.
 * Centralised here so no magic strings are scattered across
 * services, middleware, or API routes.
 * Contributes zero cyclomatic complexity — pure data.
 */

/** Routes requiring a valid JWT to access. */
export const PROTECTED_ROUTES = [
  "/dashboard",
  "/api/patients",
  "/api/appointments",
  "/api/clinical-encounters",
  "/api/admin",
  "/api/pharmacy",
  "/api/laboratory",
  "/api/billing",
  "/api/reports",
];

/** Redirect targets. */
export const LOGIN_ROUTE   = "/login";
export const DEFAULT_REDIRECT = "/dashboard";

/** MongoDB collection names. */
export const COLLECTIONS = {
  USERS:               "users",
  PATIENTS:            "patients",
  CLINICAL_ENCOUNTERS: "clinical_encounters",
  APPOINTMENTS:        "appointments",
  STAFF:               "staff_profiles",
  DEPARTMENTS:         "departments",
  HOSPITAL_SETTINGS:   "hospital_settings",
  MEDICINES:           "medicines",
  INVENTORY_MOVEMENTS: "inventory_movements",
  DISPENSES:           "dispenses",
  LABORATORY_TESTS:    "laboratory_tests",
  LABORATORY_REQUESTS: "laboratory_requests",
  SERVICE_CHARGES:     "service_charges",
  INVOICES:            "invoices",
  PAYMENTS:            "payments",
} as const;

/** Patient ID prefix for generated IDs. */
export const PATIENT_ID_PREFIX = "PAT";

/** JWT cookie name used across middleware and auth service. */
export const AUTH_COOKIE_NAME = "prms_token";