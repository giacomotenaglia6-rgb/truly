import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ path: ".env" });
dotenv.config();

const [, , rawQuery] = process.argv;
const query = String(rawQuery || "").trim();

if (!process.env.MONGODB_URI) {
  throw new Error("MONGODB_URI is not configured in .env");
}

if (!query) {
  throw new Error("Usage: node scripts/listMatchingUsers.mjs <query>");
}

const userSchema = new mongoose.Schema({}, { strict: false, collection: "users" });
const User = mongoose.models.ListMatchingUsersUser || mongoose.model("ListMatchingUsersUser", userSchema);

await mongoose.connect(process.env.MONGODB_URI);

try {
  const matcher = new RegExp(query, "i");
  const users = await User.find({
    $or: [{ email: matcher }, { name: matcher }, { surname: matcher }]
  })
    .select("email name surname status role")
    .sort({ createdAt: -1 })
    .lean();

  console.log(JSON.stringify(users, null, 2));
} finally {
  await mongoose.disconnect();
}
