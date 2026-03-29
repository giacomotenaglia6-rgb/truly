import Groq from "groq-sdk";
import { config } from "../core/config.js";

let client;

export function getGroqClient() {
  if (!config.groqApiKey) {
    throw new Error("GROQ_API_KEY is missing. Add it to your .env file.");
  }

  if (!client) {
    client = new Groq({ apiKey: config.groqApiKey });
  }

  return client;
}
