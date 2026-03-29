import { retrieveContextForClaim } from "../retrieval/retrieveContext.js";
import { getFactCheckChain } from "./factCheckChain.js";

export async function runFactCheckPipeline(claim) {
  const { context, sources } = await retrieveContextForClaim(claim, { topK: 5 });
  const chain = getFactCheckChain();

  const llmResponse = await chain.invoke({
    claim,
    context
  });

  return {
    llmResponse,
    sources,
    contextUsed: context
  };
}
