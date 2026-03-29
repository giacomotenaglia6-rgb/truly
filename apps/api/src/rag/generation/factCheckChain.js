import { ChatGroq } from "@langchain/groq";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { RunnableSequence } from "@langchain/core/runnables";
import { config } from "../../core/config.js";
import { factCheckPrompt } from "./factCheckPrompt.js";

let factCheckChain;

export function getFactCheckChain() {
  if (!config.groqApiKey) {
    throw new Error("GROQ_API_KEY is missing. Add it to your .env file.");
  }

  if (!factCheckChain) {
    const model = new ChatGroq({
      apiKey: config.groqApiKey,
      model: config.groqModel,
      temperature: 0.2
    });

    factCheckChain = RunnableSequence.from([factCheckPrompt, model, new StringOutputParser()]);
  }

  return factCheckChain;
}
