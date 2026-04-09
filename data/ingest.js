/**
 * Ingest script — run manually: node ingest.js
 *
 * Reads all PDFs in data/raw/, splits them into chunks, embeds each chunk
 * with a local model (all-MiniLM-L6-v2), and upserts the results into the
 * MongoDB ragdocuments collection.
 *
 * Processed files are tracked in data/cache/processed.json so re-running
 * the script only processes new files.
 */

import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import mongoose from "mongoose";
import { pipeline, env as transformersEnv } from "@xenova/transformers";

// ── Resolve paths ─────────────────────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const RAW_DIR       = path.resolve(__dirname, "raw");
const CACHE_DIR     = path.resolve(__dirname, "cache");
const REGISTRY_PATH = path.resolve(CACHE_DIR, "processed.json");
const MODELS_DIR    = path.resolve(CACHE_DIR, "models");

// Store HuggingFace model cache inside data/cache/models (keeps project tidy)
transformersEnv.cacheDir = MODELS_DIR;

// ── PDF parser (CommonJS → ESM bridge) ────────────────────────────────────────

const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");

// ── MongoDB schema (inline — avoids importing the API package) ────────────────

const RagDocumentSchema = new mongoose.Schema(
  {
    title:       { type: String,   required: true },
    sourceUrl:   { type: String,   required: true },
    chunkText:   { type: String,   required: true },
    embedding:   { type: [Number], default: [] },
    metadata:    { type: Object,   default: {} }
  },
  { timestamps: true }
);

const RagDocument =
  mongoose.models.RagDocument ||
  mongoose.model("RagDocument", RagDocumentSchema);

// ── Chunking ───────────────────────────────────────────────────────────────────

const CHUNK_SIZE    = 1500; // characters
const CHUNK_OVERLAP = 200;  // characters

function splitIntoChunks(text) {
  // Normalise whitespace (PDFs often have excessive newlines / spaces)
  const normalised = text.replace(/\s+/g, " ").trim();

  const chunks = [];
  let start = 0;

  while (start < normalised.length) {
    const end = Math.min(start + CHUNK_SIZE, normalised.length);
    chunks.push(normalised.slice(start, end).trim());
    if (end === normalised.length) break;
    start += CHUNK_SIZE - CHUNK_OVERLAP;
  }

  return chunks.filter((c) => c.length > 50); // drop tiny tail chunks
}

// ── Embedding ─────────────────────────────────────────────────────────────────

let _embedder = null;

async function getEmbedder() {
  if (!_embedder) {
    console.log("Loading embedding model (first run downloads ~25 MB)…");
    _embedder = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
    console.log("Embedding model ready.");
  }
  return _embedder;
}

async function embed(text) {
  const embedder = await getEmbedder();
  const output   = await embedder(text, { pooling: "mean", normalize: true });
  return Array.from(output.data);
}

// ── Registry helpers ───────────────────────────────────────────────────────────

function loadRegistry() {
  if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (!fs.existsSync(REGISTRY_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf-8"));
  } catch {
    return {};
  }
}

function saveRegistry(registry) {
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2), "utf-8");
}

// ── Main ───────────────────────────────────────────────────────────────────────

async function main() {
  // 1. Connect to MongoDB
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error("MONGODB_URI not set in .env");
    process.exit(1);
  }

  console.log("Connecting to MongoDB…");
  await mongoose.connect(mongoUri);
  console.log("Connected.");

  // 2. Find PDFs in data/raw/
  const allFiles = fs.readdirSync(RAW_DIR).filter((f) => f.toLowerCase().endsWith(".pdf"));
  if (allFiles.length === 0) {
    console.log("No PDF files found in data/raw/. Nothing to do.");
    await mongoose.disconnect();
    return;
  }

  // 3. Filter already-processed files
  const registry  = loadRegistry();
  const newFiles  = allFiles.filter((f) => !registry[f]);

  if (newFiles.length === 0) {
    console.log(`All ${allFiles.length} file(s) already ingested. Nothing to do.`);
    console.log("To force re-ingestion, delete data/cache/processed.json");
    await mongoose.disconnect();
    return;
  }

  console.log(`Found ${newFiles.length} new file(s) to ingest: ${newFiles.join(", ")}`);

  // 4. Process each new PDF
  for (const filename of newFiles) {
    console.log(`\n── Processing: ${filename}`);
    const filePath = path.resolve(RAW_DIR, filename);
    const title    = path.basename(filename, ".pdf").replace(/[_-]+/g, " ");

    // Parse PDF
    let text;
    try {
      const buffer = fs.readFileSync(filePath);
      const parsed = await pdfParse(buffer);
      text = parsed.text;
      console.log(`  Parsed: ${text.length} characters, ${parsed.numpages} pages`);
    } catch (err) {
      console.error(`  Failed to parse ${filename}:`, err.message);
      continue;
    }

    // Chunk
    const chunks = splitIntoChunks(text);
    console.log(`  Split into ${chunks.length} chunks`);

    // Embed + upsert each chunk
    let upserted = 0;
    for (let i = 0; i < chunks.length; i++) {
      const chunkText  = chunks[i];
      const embedding  = await embed(chunkText);

      await RagDocument.findOneAndUpdate(
        { sourceUrl: filename, "metadata.chunkIndex": i },
        {
          title,
          sourceUrl: filename,
          chunkText,
          embedding,
          metadata: { chunkIndex: i, totalChunks: chunks.length }
        },
        { upsert: true, new: true }
      );

      upserted++;
      process.stdout.write(`\r  Embedded chunk ${i + 1}/${chunks.length}`);
    }
    console.log(`\n  Upserted ${upserted} chunks for "${title}"`);

    // Mark as processed
    registry[filename] = {
      processedAt:  new Date().toISOString(),
      chunks:       chunks.length,
      title
    };
    saveRegistry(registry);
  }

  console.log("\nIngestion complete.");
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
