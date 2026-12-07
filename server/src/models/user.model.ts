import { model, models, Schema, type InferSchemaType, type Model } from "mongoose";
import type { UserRole } from "../shared/types";

export type AccountApprovalStatus = "NOT_REQUIRED" | "PENDING" | "APPROVED";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ["CANDIDATE", "PROCTOR", "ADMIN"] satisfies UserRole[], required: true },
    isActive: { type: Boolean, default: true, required: true },
    approvalStatus: {
      type: String,
      enum: ["NOT_REQUIRED", "PENDING", "APPROVED"] satisfies AccountApprovalStatus[],
      default: "NOT_REQUIRED",
      required: true,
    },
  },
  { timestamps: true },
);

export type UserDocument = InferSchemaType<typeof userSchema>;
export const User = (models.User as Model<UserDocument>) || model<UserDocument>("User", userSchema);
