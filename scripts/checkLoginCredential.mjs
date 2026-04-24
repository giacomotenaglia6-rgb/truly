import dotenv from "dotenv";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

dotenv.config({ path: ".env" });
dotenv.config();

const [, , rawEmail, rawPassword] = process.argv;
const email = String(rawEmail || "").trim().toLowerCase();
const password = String(rawPassword || "");

if (!process.env.MONGODB_URI) {
  throw new Error("MONGODB_URI is not configured in .env");
}

if (!email || !password) {
  throw new Error("Usage: node scripts/checkLoginCredential.mjs <email> <password>");
}

const userSchema = new mongoose.Schema({}, { strict: false, collection: "users" });
const User = mongoose.models.CredentialCheckUser || mongoose.model("CredentialCheckUser", userSchema);

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

await mongoose.connect(process.env.MONGODB_URI);

try {
  const user = await User.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") }).select("+passwordHash");

  if (!user) {
    console.log(JSON.stringify({ found: false, email }, null, 2));
  } else {
    const passwordMatches = await bcrypt.compare(password, String(user.passwordHash || ""));
    console.log(
      JSON.stringify(
        {
          found: true,
          email: user.email,
          name: user.name,
          role: user.role || "user",
          status: user.status || "not verified",
          passwordMatches
        },
        null,
        2
      )
    );
  }
} finally {
  await mongoose.disconnect();
}
