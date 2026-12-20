import "@/models/demoWriterGuard";
import mongoose, { Document, Model, Schema } from "mongoose";

interface IAdminRoleFenceDocument extends Document {
  fenceId: string;
  revision: number;
}

const AdminRoleFenceSchema = new Schema<IAdminRoleFenceDocument>(
  {
    fenceId: { type: String, required: true, unique: true, default: "admin-role-fence" },
    revision: { type: Number, default: 0, min: 0 },
  },
  { collection: "admin_role_fences", versionKey: false }
);

const AdminRoleFenceModel: Model<IAdminRoleFenceDocument> =
  mongoose.models.AdminRoleFence ??
  mongoose.model<IAdminRoleFenceDocument>("AdminRoleFence", AdminRoleFenceSchema);

export default AdminRoleFenceModel;
