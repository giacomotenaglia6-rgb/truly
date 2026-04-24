import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ path: ".env" });
dotenv.config();

const adminEmail = String(process.env.ADMIN_EMAIL || "giacomo.tenaglia6@gmail.com").trim().toLowerCase();
const mongoUri = process.env.MONGODB_URI || "";

if (!mongoUri) {
  throw new Error("MONGODB_URI is not configured in .env");
}

if (!adminEmail) {
  throw new Error("ADMIN_EMAIL is not configured");
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const adminEmailPattern = new RegExp(`^${escapeRegex(adminEmail)}$`, "i");

const userSchema = new mongoose.Schema({}, { strict: false, collection: "users" });
const User = mongoose.models.RoleSyncUser || mongoose.model("RoleSyncUser", userSchema);

await mongoose.connect(mongoUri);

try {
  const nonAdmin = await User.updateMany({ email: { $not: adminEmailPattern } }, { $set: { role: "user" } });
  const admin = await User.updateMany({ email: adminEmailPattern }, { $set: { role: "admin" } });

  console.log(
    JSON.stringify({
      adminEmail,
      nonAdminMatched: nonAdmin.matchedCount,
      nonAdminModified: nonAdmin.modifiedCount,
      adminMatched: admin.matchedCount,
      adminModified: admin.modifiedCount
    })
  );
} finally {
  await mongoose.disconnect();
}