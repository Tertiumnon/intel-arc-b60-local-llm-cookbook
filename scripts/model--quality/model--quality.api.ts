import { samplingFor } from "./model--quality.constants";
import type { QualityApi, QualityReply } from "./model--quality.types";

const headers = (api: QualityApi): Record<string, string> => ({ Authorization: `Bearer ${api.key}`, "Content-Type": "application/json" });

const tokenEndpoint = (api: QualityApi): string => (api.strata ? `${api.base}/messages/count_tokens` : `${api.base.slice(0, -3)}/tokenize`);

const tokenBody = (api: QualityApi, text: string): string => JSON.stringify(api.strata ? { model: api.model, messages: [{ role: "user", content: text }] } : { content: text, add_special: true });

/** Does the engine expose a tokenizer endpoint? Only a 4xx means no; a 5xx is a broken server and must not be hidden. */
export const hasTokenEndpoint = async (api: QualityApi): Promise<boolean> => {
  const response = await fetch(tokenEndpoint(api), { method: "POST", headers: headers(api), body: tokenBody(api, "test"), signal: AbortSignal.timeout(30000) });
  if (response.ok) return true;
  if (response.status >= 500) throw new Error(`Token endpoint failed (HTTP ${response.status}) - check the AI server`);
  return false;
};

export const countTokens = async (api: QualityApi, text: string): Promise<number> => {
  const response = await fetch(tokenEndpoint(api), {
    method: "POST", headers: headers(api), body: tokenBody(api, text), signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Token counting failed (HTTP ${response.status}): the served model has no ${api.strata ? "/messages/count_tokens" : "/tokenize"} endpoint; padded quality tasks need llama.cpp or Strata`);
  const data = await response.json() as { input_tokens?: number; tokens?: unknown[] };
  const count = api.strata ? data.input_tokens : data.tokens?.length;
  if (!Number.isInteger(count) || count === undefined || count < 0) throw new Error("Token counting returned no valid count - check the server tokenizer");
  return count;
};

/**
 * The engine's own answer to "how long is this prompt?", for the engines that expose no tokenizer endpoint
 * (arcis, xe-serve). One completion of a single token carries `usage.prompt_tokens`, which is the number the server
 * actually used - the chat template included. It costs a prefill per call, so the caller measures as few times as it can.
 */
export const measurePrompt = async (api: QualityApi, prompt: string): Promise<number> => {
  const response = await fetch(`${api.base}/chat/completions`, {
    method: "POST", headers: headers(api),
    body: JSON.stringify({ ...samplingFor(api.model), model: api.model, messages: [{ role: "user", content: prompt }], max_tokens: 1, stream: false }),
    signal: AbortSignal.timeout(600000),
  });
  if (!response.ok) {
    let detail = "";
    try {
      const data = (await response.json()) as { error?: { message?: string } | string };
      detail = typeof data.error === "string" ? data.error : data.error?.message ?? "";
    } catch { detail = ""; }
    throw new Error(`Prompt measurement failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);
  }
  const data = await response.json() as { usage?: { prompt_tokens?: number } };
  const count = data.usage?.prompt_tokens;
  if (!Number.isInteger(count) || count === undefined || count < 0) throw new Error(`The served model ${api.model} reports no usage.prompt_tokens, so its prompt length cannot be measured - run padded quality tasks on llama.cpp or Strata`);
  return count;
};

/** Send one task. A `null` effort omits `reasoning_effort` entirely - see model--quality.reasoning.ts. */
export const ask = async (options: {
  api: QualityApi; prompt: string; effort: string | null; maxTokens: number; temperature?: number; seed?: number; thinkingOff?: boolean;
}): Promise<QualityReply> => {
  const { api, prompt, effort, maxTokens } = options;
  const started = performance.now();
  const response = await fetch(`${api.base}/chat/completions`, {
    method: "POST", headers: { Authorization: `Bearer ${api.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...samplingFor(api.model), temperature: options.temperature === undefined ? samplingFor(api.model).temperature : options.temperature, seed: options.seed === undefined ? samplingFor(api.model).seed : options.seed, model: api.model, messages: [{ role: "user", content: prompt }], max_tokens: maxTokens, ...
(effort === null ? {} : { reasoning_effort: effort }),
    ...(options.thinkingOff ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    stream: true, stream_options: { include_usage: true } }),
    signal: AbortSignal.timeout(3600000),
  });
  if (!response.ok) {
    let detail = "";
    try {
      const data = (await response.json()) as { error?: { message?: string } | string };
      detail = typeof data.error === "string" ? data.error : data.error?.message ?? "";
    } catch { detail = ""; }
    throw new Error(`Model request failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);
  }
  if (!response.body) throw new Error("Model response has no stream");
  let text = "", reasoning = "", finish = "", buffer = "";
  let completionTokens: number | null = null, promptTokens: number | null = null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    buffer += decoder.decode(read.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
      const data = JSON.parse(line.slice(6)) as { error?: unknown; choices?: Array<{ finish_reason?: string | null; delta?: { content?: string; reasoning_content?: string; reasoning?: string } }>; usage?: { completion_tokens?: number; prompt_tokens?: number } };
      if (data.error) throw new Error("Model response stream reported an error");
      const choice = data.choices?.[0];
      if (choice?.delta?.content) text += choice.delta.content;
      const thought = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning;
      if (thought) reasoning += thought;
      if (choice?.finish_reason) finish = choice.finish_reason;
      if (data.usage) {
        completionTokens = data.usage.completion_tokens ?? completionTokens;
        promptTokens = data.usage.prompt_tokens ?? promptTokens;
      }
    }
  }
  if (!finish) throw new Error("Model response ended without a finish reason");
  return { text, reasoning, finish, completionTokens, promptTokens, seconds: (performance.now() - started) / 1000 };
};
