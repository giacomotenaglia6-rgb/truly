import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ path: ".env" });
dotenv.config();

const mongoUri = process.env.MONGODB_URI || "";

if (!mongoUri) {
  throw new Error("MONGODB_URI is not configured in .env");
}

const userSchema = new mongoose.Schema({}, { strict: false, collection: "users" });
const User = mongoose.models.NormalizeUserEmailsUser || mongoose.model("NormalizeUserEmailsUser", userSchema);

await mongoose.connect(mongoUri);

try {
  const users = await User.find({ email: { $exists: true, $type: "string" } }).select("email");
  let modifiedCount = 0;

  for (const user of users) {
    const normalizedEmail = String(user.email || "").trim().toLowerCase();
    if (normalizedEmail && normalizedEmail !== user.email) {
      user.email = normalizedEmail;
      await user.save();
      modifiedCount += 1;
    }
  }

  console.log(JSON.stringify({ checked: users.length, modified: modifiedCount }, null, 2));
} finally {
  await mongoose.disconnect();
}