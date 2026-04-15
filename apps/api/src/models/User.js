import mongoose from "mongoose";

const UserSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    surname: { type: String, default: "", trim: true },
    birthDate: { type: Date, default: null },
    passwordHash: { type: String, required: true, select: false },
    resetPasswordTokenHash: { type: String, default: "", select: false },
    resetPasswordExpiresAt: { type: Date, default: null, select: false }
  },
  { timestamps: true }
);

export const User = mongoose.model("User", UserSchema);
