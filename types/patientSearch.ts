import { z } from "zod";
import { Gender, PatientStatus } from "@/types/patient";

export const PatientSearchSchema = z.object({
  query: z.string().trim().max(100).optional(),
  patientId: z.string().trim().max(100).optional(),
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  phoneNumber: z.string().trim().max(32).optional(),
  email: z.string().trim().max(254).optional(),
  status: z.enum(["Active", "Inactive"]).optional(),
  page: z.number().int().min(1).max(100000).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  sortBy: z.enum(["patientId", "firstName", "lastName", "status"]).default("lastName"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
}).strict();

export type PatientSearchRequest = z.input<typeof PatientSearchSchema>;
export type ParsedPatientSearchRequest = z.output<typeof PatientSearchSchema>;

/** Search list DTO intentionally excludes contact and demographic details. */
export interface PatientSearchResult {
  patientId: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  status: PatientStatus;
}

export interface PatientSearchResponse {
  results: PatientSearchResult[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
