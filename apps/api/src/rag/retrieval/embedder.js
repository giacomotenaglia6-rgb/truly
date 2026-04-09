import { pipeline } from "@xenova/transformers";

let _embedder = null;

/**
 * Singleton — loads the model once on first use (~25 MB, cached locally).
 * Subsequent calls return the already-loaded pipeline immediately.
 */
async function getEmbedder() {
  if (!_embedder) {
    _embedder = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
  }
  return _embedder;
}

/**
 * Returns a 384-dimensional normalised embedding vector for the given text.
 */
export async function embedText(text) {
  const embedder = await getEmbedder();
  const output   = await embedder(text, { pooling: "mean", normalize: true });
  return Array.from(output.data);
}
