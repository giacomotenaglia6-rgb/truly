import { RagDocument } from "../../models/RagDocument.js";
import { embedText } from "./embedder.js";

function cosineSimilarity(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na  += a[i] * a[i];
    nb  += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export async function retrieveContextForClaim(claim, { topK = 5 } = {}) {
  // Fetch docs that have been embedded (skip placeholder docs with no vectors)
  const docs = await RagDocument.find({ "embedding.0": { $exists: true } }).lean();

  if (docs.length === 0) {
    // Fallback: latest documents (before any ingestion has happened)
    const fallback = await RagDocument.find().sort({ createdAt: -1 }).limit(topK).lean();
    return {
      context: fallback.map((d, i) => `[Doc ${i + 1}] ${d.title}\n${d.chunkText}`).join("\n\n") || "No documents available.",
      sources: fallback.map((d) => ({ id: d._id, title: d.title, sourceUrl: d.sourceUrl }))
    };
  }

  // Embed the claim and rank by cosine similarity
  const claimVec = await embedText(claim);

  const scored = docs
    .map((doc) => ({ doc, score: cosineSimilarity(claimVec, doc.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  const topDocs = scored.map((s) => s.doc);

  return {
    context: topDocs.map((d, i) => `[Doc ${i + 1}] ${d.title}\n${d.chunkText}`).join("\n\n"),
    sources: topDocs.map((d) => ({ id: d._id, title: d.title, sourceUrl: d.sourceUrl }))
  };
}
