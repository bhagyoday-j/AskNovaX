import { config } from '../config.js';
import { query } from '../db.js';

/** Rough token estimate used only when the provider does not report usage. */
export function estimateTokens(text) {
  return Math.max(1, Math.ceil(String(text || '').length / 4));
}

export function usageRates() {
  return {
    currency: config.usage.currency,
    promptPer1M: config.usage.promptPricePer1M,
    completionPer1M: config.usage.completionPricePer1M,
    embeddingPer1M: config.usage.embeddingPricePer1M,
    model: config.llm.model,
  };
}

/** Estimated cost in USD (provider invoices are the source of truth). */
export function estimateCost({ promptTokens = 0, completionTokens = 0, embeddingTokens = 0 }) {
  const prompt = (Number(promptTokens) / 1_000_000) * config.usage.promptPricePer1M;
  const completion = (Number(completionTokens) / 1_000_000) * config.usage.completionPricePer1M;
  const embedding = (Number(embeddingTokens) / 1_000_000) * config.usage.embeddingPricePer1M;
  return Math.round((prompt + completion + embedding) * 1_000_000) / 1_000_000;
}

/**
 * Records one billable AI chat turn. `message_id` is unique in the database,
 * so a retried request or duplicated stream can never double count usage.
 */
export async function recordChatUsage({
  businessId,
  conversationId = null,
  messageId = null,
  promptTokens = 0,
  completionTokens = 0,
  model = config.llm.model,
  source = 'widget',
  estimated = true,
}) {
  const prompt = Math.max(0, Math.round(Number(promptTokens) || 0));
  const completion = Math.max(0, Math.round(Number(completionTokens) || 0));
  const total = prompt + completion;
  const cost = estimateCost({ promptTokens: prompt, completionTokens: completion });

  const { rowCount } = await query(
    `INSERT INTO usage_logs
       (business_id, type, tokens, cost, model, prompt_tokens, completion_tokens,
        total_tokens, estimated, source, conversation_id, message_id)
     VALUES ($1, 'chat', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (message_id) WHERE message_id IS NOT NULL DO NOTHING`,
    [
      businessId,
      total,
      cost,
      model,
      prompt,
      completion,
      total,
      estimated,
      source,
      conversationId,
      messageId,
    ]
  );

  return { recorded: rowCount > 0, tokens: total, cost };
}

/** Embedding work runs locally; cost is 0 unless a price is configured. */
export async function recordEmbeddingUsage({
  businessId,
  tokens = 0,
  source = 'ingestion',
  model = config.embeddings.model,
}) {
  const total = Math.max(0, Math.round(Number(tokens) || 0));
  const cost = estimateCost({ embeddingTokens: total });

  await query(
    `INSERT INTO usage_logs
       (business_id, type, tokens, cost, model, prompt_tokens, completion_tokens,
        total_tokens, estimated, source)
     VALUES ($1, 'embedding', $2, $3, $4, 0, 0, $2, true, $5)`,
    [businessId, total, cost, model, source]
  );
}
