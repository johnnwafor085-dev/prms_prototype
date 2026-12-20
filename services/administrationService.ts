import { ClientSession, Types } from "mongoose";
import {
  endDemoAwareSession,
  runDemoAwareTransaction,
  startDemoAwareSession,
} from "@/lib/demoAwareTransaction";
import { nanoid } from "nanoid";
import AdminRoleFenceModel from "@/models/AdminRoleFence";
import DepartmentModel from "@/models/Department";
import HospitalSettingsModel from "@/models/HospitalSettings";
import StaffProfileModel from "@/models/StaffProfile";
import UserModel from "@/models/User";
import { CurrentUser } from "@/lib/currentUser";
import { hashPassword } from "@/lib/password";
import { connectToDatabase } from "@/lib/mongodb";
import { isSprint8RoleAllowed } from "@/lib/sprint8Policy";
import { UserRole } from "@/types";
import {
  AccountUpdateSchema,
  DepartmentCreateSchema,
  DepartmentResponse,
  DepartmentUpdateSchema,
  HospitalSettings,
  HospitalSettingsSchema,
  UserAccountCreateSchema,
  StaffCreateSchema,
  StaffProfileResponse,
  StaffUpdateInput,
  StaffUpdateSchema,
} from "@/types/staff";
import {
  demoBlockedMessage,
  isDemoBlockedOperation,
} from "@/lib/demoMode";

export type AdministrationFailureReason =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "SERVER_ERROR";

export interface AdministrationFailure {
  success: false;
  reason: AdministrationFailureReason;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type AdministrationResult<T> =
  | { success: true; value: T }
  | AdministrationFailure;

interface StoredDepartment {
  _id: Types.ObjectId;
  departmentId: string;
  name: string;
  description?: string;
  isActive: boolean;
}

interface StoredStaff {
  _id: Types.ObjectId;
  staffId: string;
  employeeId: string;
  fullName: string;
  jobTitle: string;
  phone?: string;
  department?: Types.ObjectId;
  user?: Types.ObjectId;
  isActive: boolean;
}

interface StoredAccount {
  _id: Types.ObjectId;
  username: string;
  email: string;
  role: UserRole;
  isActive?: boolean;
}

function failure(
  reason: AdministrationFailureReason,
  message: string,
  fieldErrors?: Record<string, string[]>
): AdministrationFailure {
  return { success: false, reason, message, fieldErrors };
}

async function authorizeAdmin(actor: CurrentUser): Promise<boolean> {
  if (!Types.ObjectId.isValid(actor.userId) || !isSprint8RoleAllowed(actor.role, "administration")) {
    return false;
  }
  await connectToDatabase();
  const user = await UserModel.findById(actor.userId)
    .select("_id role isActive")
    .lean<{ _id: Types.ObjectId; role: UserRole; isActive?: boolean }>()
    .exec();
  return user?.role === UserRole.ADMIN && user.isActive !== false;
}

async function lockAdminRoleChanges(session: ClientSession): Promise<void> {
  await AdminRoleFenceModel.findOneAndUpdate(
    { fenceId: "admin-role-fence" },
    { $inc: { revision: 1 } },
    { upsert: true, session, new: true }
  ).exec();
}

function toDepartmentResponse(item: StoredDepartment): DepartmentResponse {
  return {
    departmentId: item.departmentId,
    name: item.name,
    description: item.description,
    isActive: item.isActive,
  };
}

async function toStaffResponse(item: StoredStaff): Promise<StaffProfileResponse> {
  const [department, account] = await Promise.all([
    item.department
      ? DepartmentModel.findById(item.department)
          .select("departmentId name description isActive")
          .lean<StoredDepartment>()
          .exec()
      : null,
    item.user
      ? UserModel.findById(item.user)
          .select("username email role isActive")
          .lean<StoredAccount>()
          .exec()
      : null,
  ]);
  return {
    staffId: item.staffId,
    employeeId: item.employeeId,
    fullName: item.fullName,
    jobTitle: item.jobTitle,
    phone: item.phone,
    department: department ? toDepartmentResponse(department) : undefined,
    isActive: item.isActive,
    account: account
      ? {
          username: account.username,
          email: account.email,
          role: account.role,
          isActive: account.isActive !== false,
        }
      : undefined,
  };
}

export async function listDepartments(
  actor: CurrentUser
): Promise<AdministrationResult<DepartmentResponse[]>> {
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const departments = await DepartmentModel.find()
    .sort({ name: 1 })
    .lean<StoredDepartment[]>()
    .exec();
  return { success: true, value: departments.map(toDepartmentResponse) };
}

export async function createDepartment(
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<DepartmentResponse>> {
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = DepartmentCreateSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Department details are invalid.");
  const existing = await DepartmentModel.exists({
    name: { $regex: `^${escapeRegex(parsed.data.name)}$`, $options: "i" },
  });
  if (existing) return failure("CONFLICT", "A department with this name already exists.");
  const department = await DepartmentModel.create({
    departmentId: `DEP-${nanoid(12)}`,
    ...parsed.data,
  });
  return {
    success: true,
    value: toDepartmentResponse(department.toObject() as unknown as StoredDepartment),
  };
}

export async function updateDepartment(
  departmentId: string,
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<DepartmentResponse>> {
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = DepartmentUpdateSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Department details are invalid.");
  const updated = await DepartmentModel.findOneAndUpdate(
    { departmentId },
    { $set: parsed.data },
    { new: true, runValidators: true }
  ).lean<StoredDepartment>().exec();
  if (!updated) return failure("NOT_FOUND", "Department was not found.");
  return { success: true, value: toDepartmentResponse(updated) };
}

export async function listStaff(
  actor: CurrentUser
): Promise<AdministrationResult<StaffProfileResponse[]>> {
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const staff = await StaffProfileModel.find()
    .sort({ fullName: 1 })
    .lean<StoredStaff[]>()
    .exec();
  return { success: true, value: await Promise.all(staff.map(toStaffResponse)) };
}

async function validateDepartment(departmentId?: string): Promise<boolean> {
  if (!departmentId) return true;
  return Boolean(
    await DepartmentModel.exists({ departmentId, isActive: true })
  );
}

export async function createStaff(
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<StaffProfileResponse>> {
  if (isDemoBlockedOperation("staff")) {
    return failure("FORBIDDEN", demoBlockedMessage("staff"));
  }
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = StaffCreateSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Staff details are invalid.");
  if (!(await validateDepartment(parsed.data.departmentId))) {
    return failure("VALIDATION", "Select an active department.");
  }
  const duplicateEmployee = await StaffProfileModel.exists({
    employeeId: parsed.data.employeeId,
  });
  if (duplicateEmployee) return failure("CONFLICT", "Employee ID is already in use.");
  if (parsed.data.account) {
    const duplicateEmail = await UserModel.exists({
      email: parsed.data.account.email.toLowerCase(),
    });
    if (duplicateEmail) return failure("CONFLICT", "Account email is already in use.");
  }

  const session = await startDemoAwareSession();
  let createdStaff: StoredStaff | null = null;
  try {
    await runDemoAwareTransaction(session, async () => {
      let userId: Types.ObjectId | undefined;
      if (parsed.data.account) {
        if (parsed.data.account.role === UserRole.ADMIN) {
          await lockAdminRoleChanges(session);
        }
        const password = await hashPassword(parsed.data.account.password);
        const [user] = await UserModel.create(
          [{
            username: parsed.data.account.username,
            email: parsed.data.account.email.toLowerCase(),
            password,
            role: parsed.data.account.role,
            isActive: true,
          }],
          { session }
        );
        userId = user._id as Types.ObjectId;
      }

      const department = parsed.data.departmentId
        ? await DepartmentModel.findOne({ departmentId: parsed.data.departmentId })
            .select("_id")
            .session(session)
            .lean<{ _id: Types.ObjectId }>()
            .exec()
        : null;
      const [staff] = await StaffProfileModel.create(
        [{
          staffId: `STF-${nanoid(12)}`,
          employeeId: parsed.data.employeeId,
          fullName: parsed.data.fullName,
          jobTitle: parsed.data.jobTitle,
          phone: parsed.data.phone,
          department: department?._id,
          user: userId,
          isActive: true,
        }],
        { session }
      );
      createdStaff = staff.toObject() as unknown as StoredStaff;
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return failure("CONFLICT", "Staff ID, username, or account email is already in use.");
    }
    throw error;
  } finally {
    await endDemoAwareSession(session);
  }
  if (!createdStaff) return failure("SERVER_ERROR", "Staff profile was not created.");
  return { success: true, value: await toStaffResponse(createdStaff) };
}

export async function updateStaff(
  staffId: string,
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<StaffProfileResponse>> {
  if (isDemoBlockedOperation("staff")) {
    return failure("FORBIDDEN", demoBlockedMessage("staff"));
  }
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = StaffUpdateSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Staff details are invalid.");
  const current = await StaffProfileModel.findOne({ staffId })
    .select("_id user")
    .lean<{ _id: Types.ObjectId; user?: Types.ObjectId }>()
    .exec();
  if (!current) return failure("NOT_FOUND", "Staff profile was not found.");
  const updates = await buildStaffUpdates(parsed.data);
  if (!updates) return failure("VALIDATION", "Select an active department.");
  let updated: StoredStaff | null;
  try {
    updated = await persistStaffUpdates(staffId, current, updates, parsed.data.isActive === false);
  } catch (error) {
    if (error instanceof LastAdminError) {
      return failure("CONFLICT", "The last active administrator cannot be disabled or demoted.");
    }
    throw error;
  }
  if (!updated) return failure("NOT_FOUND", "Staff profile was not found.");
  return { success: true, value: await toStaffResponse(updated) };
}

async function buildStaffUpdates(
  input: StaffUpdateInput
): Promise<Record<string, unknown> | null> {
  const updates: Record<string, unknown> = { ...input };
  if (input.departmentId === undefined) return updates;
  if (input.departmentId === null) {
    updates.department = null;
    delete updates.departmentId;
    return updates;
  }
  const department = await DepartmentModel.findOne({
    departmentId: input.departmentId,
    isActive: true,
  })
    .select("_id")
    .lean<{ _id: Types.ObjectId }>()
    .exec();
  if (!department) return null;
  updates.department = department._id;
  delete updates.departmentId;
  return updates;
}

export async function createStaffAccount(
  staffId: string,
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<StaffProfileResponse>> {
  if (isDemoBlockedOperation("account")) {
    return failure("FORBIDDEN", demoBlockedMessage("account"));
  }
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = UserAccountCreateSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Account details are invalid.");
  const staff = await StaffProfileModel.findOne({ staffId })
    .select("_id user isActive")
    .lean<{ _id: Types.ObjectId; user?: Types.ObjectId; isActive: boolean }>()
    .exec();
  if (!staff) return failure("NOT_FOUND", "Staff profile was not found.");
  if (staff.user) return failure("CONFLICT", "This staff profile already has a login account.");
  if (!staff.isActive) return failure("CONFLICT", "Activate the staff profile before linking a login account.");
  const session = await startDemoAwareSession();
  try {
    await runDemoAwareTransaction(session, async () => {
      if (parsed.data.role === UserRole.ADMIN) await lockAdminRoleChanges(session);
      const password = await hashPassword(parsed.data.password);
      const [account] = await UserModel.create(
        [{
          username: parsed.data.username,
          email: parsed.data.email.toLowerCase(),
          password,
          role: parsed.data.role,
          isActive: true,
        }],
        { session }
      );
      const linked = await StaffProfileModel.updateOne(
        { _id: staff._id, user: { $exists: false }, isActive: true },
        { $set: { user: account._id } },
        { session }
      ).exec();
      if (linked.modifiedCount !== 1) throw new AccountAlreadyLinkedError();
    });
  } catch (error) {
    if (error instanceof AccountAlreadyLinkedError) {
      return failure("CONFLICT", "This staff profile already has a login account.");
    }
    if (isDuplicateKeyError(error)) {
      return failure("CONFLICT", "Username or account email is already in use.");
    }
    throw error;
  } finally {
    await endDemoAwareSession(session);
  }
  const updated = await StaffProfileModel.findOne({ staffId }).lean<StoredStaff>().exec();
  if (!updated) return failure("NOT_FOUND", "Staff profile was not found.");
  return { success: true, value: await toStaffResponse(updated) };
}

export async function updateStaffAccount(
  staffId: string,
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<StaffProfileResponse>> {
  if (isDemoBlockedOperation("account")) {
    return failure("FORBIDDEN", demoBlockedMessage("account"));
  }
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = AccountUpdateSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Account changes are invalid.");
  const staff = await StaffProfileModel.findOne({ staffId })
    .select("_id user isActive")
    .lean<{ _id: Types.ObjectId; user?: Types.ObjectId; isActive: boolean }>()
    .exec();
  if (!staff) return failure("NOT_FOUND", "Staff profile was not found.");
  if (!staff.user) return failure("NOT_FOUND", "This staff profile has no login account.");
  if (!staff.isActive && parsed.data.isActive === true) {
    return failure("CONFLICT", "Activate the staff profile before enabling its login account.");
  }

  const persistenceFailure = await persistStaffAccountUpdate(staff, parsed.data);
  if (persistenceFailure) return persistenceFailure;
  const updated = await StaffProfileModel.findOne({ staffId })
    .lean<StoredStaff>()
    .exec();
  if (!updated) return failure("NOT_FOUND", "Staff profile was not found.");
  return { success: true, value: await toStaffResponse(updated) };
}

async function persistStaffUpdates(
  staffId: string,
  current: { _id: Types.ObjectId; user?: Types.ObjectId },
  updates: Record<string, unknown>,
  deactivating: boolean
): Promise<StoredStaff | null> {
  if (!deactivating || !current.user) {
    return StaffProfileModel.findOneAndUpdate(
      { staffId },
      { $set: updates },
      { new: true, runValidators: true }
    ).lean<StoredStaff>().exec();
  }
  const session = await startDemoAwareSession();
  try {
    await runDemoAwareTransaction(session, async () => {
      await lockAdminRoleChanges(session);
      const account = await UserModel.findById(current.user)
        .select("_id role isActive")
        .session(session)
        .lean<{ _id: Types.ObjectId; role: UserRole; isActive?: boolean }>()
        .exec();
      if (account?.role === UserRole.ADMIN && account.isActive !== false) {
        await ensureNotLastActiveAdmin(session);
      }
      await UserModel.updateOne(
        { _id: current.user },
        { $set: { isActive: false } },
        { session }
      ).exec();
      await StaffProfileModel.updateOne(
        { _id: current._id },
        { $set: updates },
        { session, runValidators: true }
      ).exec();
    });
  } finally {
    await endDemoAwareSession(session);
  }
  return StaffProfileModel.findOne({ staffId }).lean<StoredStaff>().exec();
}

async function persistStaffAccountUpdate(
  staff: { _id: Types.ObjectId; user?: Types.ObjectId; isActive: boolean },
  update: { role?: UserRole; isActive?: boolean }
): Promise<AdministrationFailure | null> {
  const session = await startDemoAwareSession();
  try {
    await runDemoAwareTransaction(session, async () => {
      await lockAdminRoleChanges(session);
      if (update.isActive === true) {
        const currentStaff = await StaffProfileModel.findById(staff._id)
          .select("isActive")
          .session(session)
          .lean<{ isActive: boolean }>()
          .exec();
        if (!currentStaff || !currentStaff.isActive) throw new StaffInactiveError();
      }
      const account = await UserModel.findById(staff.user)
        .select("_id role isActive")
        .session(session)
        .lean<{ _id: Types.ObjectId; role: UserRole; isActive?: boolean }>()
        .exec();
      if (!account) throw new AccountMissingError();
      const removesAdmin =
        account.role === UserRole.ADMIN &&
        account.isActive !== false &&
        ((update.role !== undefined && update.role !== UserRole.ADMIN) ||
          update.isActive === false);
      if (removesAdmin) await ensureNotLastActiveAdmin(session);
      await UserModel.updateOne({ _id: account._id }, { $set: update }, { session }).exec();
    });
    return null;
  } catch (error) {
    if (error instanceof LastAdminError) {
      return failure("CONFLICT", "The last active administrator cannot be disabled or demoted.");
    }
    if (error instanceof AccountMissingError) {
      return failure("NOT_FOUND", "This staff profile has no login account.");
    }
    if (error instanceof StaffInactiveError) {
      return failure("CONFLICT", "Activate the staff profile before enabling its login account.");
    }
    throw error;
  } finally {
    await endDemoAwareSession(session);
  }
}

async function ensureNotLastActiveAdmin(session: ClientSession): Promise<void> {
  const activeAdmins = await UserModel.countDocuments({
    role: UserRole.ADMIN,
    $or: [{ isActive: true }, { isActive: { $exists: false } }],
  }).session(session).exec();
  if (activeAdmins <= 1) throw new LastAdminError();
}

export async function getHospitalSettings(
  actor: CurrentUser
): Promise<AdministrationResult<HospitalSettings | null>> {
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const settings = await HospitalSettingsModel.findOne({ settingsId: "hospital-profile" })
    .select("-settingsId -_id -__v -createdAt -updatedAt")
    .lean<HospitalSettings>()
    .exec();
  return { success: true, value: settings ?? null };
}

export async function saveHospitalSettings(
  input: unknown,
  actor: CurrentUser
): Promise<AdministrationResult<HospitalSettings>> {
  if (!(await authorizeAdmin(actor))) return failure("FORBIDDEN", "Administrator access is required.");
  const parsed = HospitalSettingsSchema.safeParse(input);
  if (!parsed.success) return failure("VALIDATION", "Hospital settings are invalid.");
  const settings = await HospitalSettingsModel.findOneAndUpdate(
    { settingsId: "hospital-profile" },
    { $set: parsed.data },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  ).select("-settingsId -_id -__v -createdAt -updatedAt").lean<HospitalSettings>().exec();
  if (!settings) return failure("SERVER_ERROR", "Hospital settings could not be saved.");
  return { success: true, value: settings };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === 11000;
}

class LastAdminError extends Error {}
class AccountMissingError extends Error {}
class AccountAlreadyLinkedError extends Error {}
class StaffInactiveError extends Error {}
