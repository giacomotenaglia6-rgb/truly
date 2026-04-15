import nodemailer from "nodemailer";
import { config } from "../core/config.js";

function createTransporter() {
  if (config.smtpHost && config.smtpUser && config.smtpPass && config.smtpFrom) {
    return {
      transporter: nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        auth: {
          user: config.smtpUser,
          pass: config.smtpPass
        }
      }),
      mode: "smtp"
    };
  }

  return {
    transporter: nodemailer.createTransport({ jsonTransport: true }),
    mode: "json"
  };
}

export async function sendPasswordResetEmail({ email, name, resetUrl }) {
  const { transporter, mode } = createTransporter();
  const fromAddress = config.smtpFrom || "no-reply@truly.local";

  const info = await transporter.sendMail({
    from: fromAddress,
    to: email,
    subject: "Reset your Truly password",
    text: [
      `Hello ${name || "there"},`,
      "",
      "We received a request to reset your Truly password.",
      `Open this link to choose a new password: ${resetUrl}`,
      "",
      "If you did not request this change, you can ignore this email."
    ].join("\n"),
    html: `
      <p>Hello ${name || "there"},</p>
      <p>We received a request to reset your Truly password.</p>
      <p><a href="${resetUrl}">Choose a new password</a></p>
      <p>If you did not request this change, you can ignore this email.</p>
    `
  });

  return {
    mode,
    preview: mode === "json" ? resetUrl : undefined,
    messageId: info.messageId
  };
}