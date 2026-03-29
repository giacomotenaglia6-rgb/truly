import { RagDocument } from "../../models/RagDocument.js";

export async function retrieveContextForClaim(_claim, { topK = 5 } = {}) {
  // Placeholder retrieval strategy: latest documents first.
  const docs = await RagDocument.find().sort({ createdAt: -1 }).limit(topK).lean();

  const context = docs
    .map((d, idx) => `[Doc ${idx + 1}] ${d.title}\n${d.chunkText}`)
    .join("\n\n");

  return {
    context: context || "No documents available.",
    sources: docs.map((d) => ({
      id: d._id,
      title: d.title,
      sourceUrl: d.sourceUrl
    }))
  };
}
