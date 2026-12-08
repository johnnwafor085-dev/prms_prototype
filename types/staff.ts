import { z } from "zod";
import { UserRole } from "@/types";

const requiredText = (max: number) =>
  z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();

export const DepartmentCreateSchema = z.object({
  name: requiredText(100),
  description: optionalText(500),
}).strict();

export const DepartmentUpdateSchema = z.object({
  name: requiredText(100).optional(),
  description: optionalText(500),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const UserAccountCreateSchema = z.object({
  username: requiredText(80),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  role: z.nativeEnum(UserRole),
}).strict();

export const StaffCreateSchema = z.object({
  employeeId: requiredText(40),
  fullName: requiredText(120),
  jobTitle: requiredText(100),
  phone: optionalText(40),
  departmentId: z.string().regex(/^DEP-[A-Za-z0-9_-]{12}$/).optional(),
  account: UserAccountCreateSchema.optional(),
}).strict();

export const StaffUpdateSchema = z.object({
  fullName: requiredText(120).optional(),
  jobTitle: requiredText(100).optional(),
  phone: optionalText(40),
  departmentId: z.string().regex(/^DEP-[A-Za-z0-9_-]{12}$/).nullable().optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const AccountUpdateSchema = z.object({
  role: z.nativeEnum(UserRole).optional(),
  isActive: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export type StaffCreateInput = z.infer<typeof StaffCreateSchema>;
export type StaffUpdateInput = z.infer<typeof StaffUpdateSchema>;
export type UserAccountCreateInput = z.infer<typeof UserAccountCreateSchema>;

export interface DepartmentResponse {
  departmentId: string;
  name: string;
  description?: string;
  isActive: boolean;
}

export interface StaffProfileResponse {
  staffId: string;
  employeeId: string;
  fullName: string;
  jobTitle: string;
  phone?: string;
  department?: DepartmentResponse;
  isActive: boolean;
  account?: {
    username: string;
    email: string;
    role: UserRole;
    isActive: boolean;
  };
}

export interface HospitalSettings {
  name: string;
  address: string;
  phone: string;
  contactEmail: string;
  timezone: string;
  operatingHours: string;
}

export const HospitalSettingsSchema = z.object({
  name: requiredText(160),
  address: requiredText(500),
  phone: requiredText(40),
  contactEmail: z.string().trim().email().max(254),
  timezone: requiredText(80).refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "Enter a valid IANA timezone."),
  operatingHours: requiredText(500),
}).strict();
