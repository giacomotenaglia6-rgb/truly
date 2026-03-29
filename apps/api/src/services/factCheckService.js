import { runFactCheckPipeline } from "../rag/generation/runFactCheckPipeline.js";

export async function runFactCheck(query) {
  const { llmResponse, sources, contextUsed } = await runFactCheckPipeline(query);

  return {
    answer: llmResponse || "No response generated.",
    llmResponse: llmResponse || "No response generated.",
    sources,
    debug: {
      contextUsed
    }
  };
}
