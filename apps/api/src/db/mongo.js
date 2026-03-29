import mongoose from "mongoose";
import { config } from "../core/config.js";

export async function connectMongo() {
  if (!config.mongoUri) {
    throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  }

  await mongoose.connect(config.mongoUri);
  console.log("MongoDB connected");
}
