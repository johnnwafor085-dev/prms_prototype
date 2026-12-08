import { Types } from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import UserModel from "@/models/User";
import { UserRole } from "@/types";

export interface CurrentUser {
  userId: string;
  username: string;
  email: string;
  role: UserRole;
}

interface StoredCurrentUser {
  _id: Types.ObjectId;
  username: string;
  email: string;
  role: UserRole;
  isActive?: boolean;
}

export async function getCurrentUser(userId: string): Promise<CurrentUser | null> {
  if (!Types.ObjectId.isValid(userId)) return null;

  await connectToDatabase();
  const user = await UserModel.findById(userId)
    .select("_id username email role isActive")
    .lean<StoredCurrentUser>()
    .exec();

  if (!user || user.isActive === false) return null;

  return {
    userId: String(user._id),
    username: user.username,
    email: user.email,
    role: user.role,
  };
}
