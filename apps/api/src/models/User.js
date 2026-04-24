import mongoose from "mongoose";

const UserSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    role: { type: String, default: "user", trim: true },
    name: { type: String, required: true, trim: true },
    surname: { type: String, default: "", trim: true },
    jobTitle: { type: String, default: "", trim: true },
    followers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User", default: [] }],
    birthDate: { type: Date, default: null },
    status: { type: String, default: "not verified", trim: true },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    profilePhoto: {
      mimeType: { type: String, default: "" },
      name: { type: String, default: "" },
      dataUrl: { type: String, default: "" }
    },
    passwordHash: { type: String, required: true, select: false },
    adminSessionTokenHash: { type: String, default: "", select: false },
    adminSessionExpiresAt: { type: Date, default: null, select: false },
    adminLastLoginAt: { type: Date, default: null },
    adminLastLoginIp: { type: String, default: "" },
    resetPasswordTokenHash: { type: String, default: "", select: false },
    resetPasswordExpiresAt: { type: Date, default: null, select: false }
  },
  { timestamps: true }
);

export const User = mongoose.model("User", UserSchema);
