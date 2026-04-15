import express from "express";
import cors from "cors";
import { config } from "./core/config.js";
import { connectMongo } from "./db/mongo.js";
import v1Routes from "./api/v1/routes.js";

const app = express();

const allowedOrigins = config.corsOrigin.split(",").map((o) => o.trim()).filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      const isConfigured = allowedOrigins.includes(origin);
      const isLocalDev =
        config.nodeEnv !== "production" && /^http:\/\/localhost:\d+$/.test(origin);

      if (isConfigured || isLocalDev) {
        return callback(null, true);
      }

      return callback(new Error("CORS blocked"));
    }
  })
);
app.use(express.json({ limit: "15mb" }));

app.use("/api/v1", v1Routes);

async function bootstrap() {
  try {
    await connectMongo();
    app.listen(config.port, () => {
      console.log(`API listening on http://localhost:${config.port}`);
    });
  } catch (error) {
    console.error("Failed to start API", error);
    process.exit(1);
  }
}

bootstrap();
