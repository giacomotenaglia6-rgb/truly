import mongoose from "mongoose";

const RagDocumentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    sourceUrl: { type: String, required: true },
    chunkText: { type: String, required: true },
    metadata: { type: Object, default: {} }
  },
  { timestamps: true }
);

export const RagDocument = mongoose.model("RagDocument", RagDocumentSchema);
