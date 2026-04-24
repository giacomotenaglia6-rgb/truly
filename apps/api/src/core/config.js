import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);
const rootEnvPath = path.resolve(currentDir, "../../../../.env");

dotenv.config({ path: rootEnvPath });
dotenv.config();

export const config = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGODB_URI || "",
  adminEmail: String(process.env.ADMIN_EMAIL || "giacomo.tenaglia6@gmail.com").trim().toLowerCase(),
  adminSessionCookieName: process.env.ADMIN_SESSION_COOKIE_NAME || "truly_admin_session",
  adminSessionTtlHours: Number(process.env.ADMIN_SESSION_TTL_HOURS || 12),
  adminLoginMaxAttempts: Number(process.env.ADMIN_LOGIN_MAX_ATTEMPTS || 5),
  adminLoginWindowMinutes: Number(process.env.ADMIN_LOGIN_WINDOW_MINUTES || 15),
  groqApiKey: process.env.GROQ_API_KEY || "",
  groqModel: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  webBaseUrl: process.env.WEB_BASE_URL || "http://localhost:5173",
  resetPasswordTtlMinutes: Number(process.env.RESET_PASSWORD_TTL_MINUTES || 60),
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || ""
};
