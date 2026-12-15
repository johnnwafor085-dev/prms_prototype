import { connectToDatabase } from "@/lib/mongodb";
import { signToken } from "@/lib/jwt";
import { DEMO_ROLE_ACCOUNTS, isDemoMode } from "@/lib/demoMode";
import UserModel from "@/models/User";
import { JwtPayload, PublicUser, UserRole } from "@/types";
import type { AuthResult } from "@/services/authService";

export async function loginAsDemoRole(role: UserRole): Promise<AuthResult> {
  if (!isDemoMode()) {
    return { success: false, message: "Demo sign-in is unavailable." };
  }

  const account = DEMO_ROLE_ACCOUNTS.find((candidate) => candidate.role === role);
  if (!account) {
    return { success: false, message: "Demo sign-in is unavailable for this role." };
  }

  await connectToDatabase();
  const user = await UserModel.findOne({
    _id: account.id,
    role: account.role,
    isActive: true,
  })
    .select("_id username email role")
    .lean()
    .exec();
  if (!user || user.email !== account.email || user.username !== account.username) {
    return { success: false, message: "The selected demo account is unavailable." };
  }

  const publicUserId = user._id.toString();
  const publicUser: PublicUser = {
    _id: publicUserId,
    username: user.username,
    email: user.email,
    role: account.role,
  };
  const payload: JwtPayload = {
    userId: publicUserId,
    email: publicUser.email,
    role: publicUser.role,
  };
  const token = await signToken(payload);

  return { success: true, user: publicUser, token };
}
