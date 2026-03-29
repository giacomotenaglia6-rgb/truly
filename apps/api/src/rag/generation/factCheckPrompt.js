import { ChatPromptTemplate } from "@langchain/core/prompts";

export const factCheckPrompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    [
      "You are a news fact-checking assistant.",
      "Use only the provided context.",
      "If context is insufficient, explicitly say so.",
      "Return a short verdict followed by rationale and confidence."
    ].join(" ")
  ],
  [
    "human",
    [
      "Claim: {claim}",
      "",
      "Context:",
      "{context}",
      "",
      "Format:",
      "Verdict: <true|false|uncertain>",
      "Rationale: <short explanation>",
      "Confidence: <low|medium|high>"
    ].join("\n")
  ]
]);
