import { config } from '../config.js';
import { query } from '../db.js';
import { streamChat } from './llm.js';
import {
  buildContextBlock,
  buildGroundedPrompt,
  NO_ANSWER_MARKER,
} from './rag.js';
import { estimateTokens } from './usage.js';
import { contextLeakProblem } from '../utils/grounding.js';
import { createSentinelFilter } from '../utils/sentinel.js';

/** Recent turns, oldest first. Human replies stay in context after a handover. */
export async function loadConversationHistory(conversationId, businessId) {
  const { rows } = await query(
    `SELECT role, content FROM messages
      WHERE conversation_id = $1 AND business_id = $2
      ORDER BY created_at DESC
      LIMIT $3`,
    [conversationId, businessId, config.rag.historyMessages]
  );
  return rows.reverse();
}

export function buildLlmMessages({ widget, sources, history }) {
  return [
    {
      role: 'system',
      content: `${buildGroundedPrompt(widget)}\n\n${buildContextBlock(sources)}`,
    },
    ...history.map((row) => ({
      role: row.role === 'visitor' ? 'user' : 'assistant',
      content: row.content,
    })),
  ];
}

/**
 * Streams a grounded answer. Only called when the conversation is AI-owned and
 * at least one knowledge chunk cleared the relevance threshold.
 */
export async function generateGroundedAnswer({
  widget,
  sources,
  conversationId,
  businessId,
  signal,
  onToken,
}) {
  const history = await loadConversationHistory(conversationId, businessId);
  const messages = buildLlmMessages({ widget, sources, history });

  let answer = '';
  const filter = createSentinelFilter(NO_ANSWER_MARKER, (text) => {
    answer += text;
    onToken(text);
  });

  const { usage } = await streamChat({
    messages,
    signal,
    onToken: (text) => filter.push(text),
  });
  filter.finish();

  // A model that starts quoting raw context labels or its system rules has
  // gone off-script; treat the turn as unanswered instead of persisting it.
  const leak = contextLeakProblem(answer);
  const answered = !filter.noAnswer && !leak && answer.trim().length > 0;
  const promptEstimate = messages.reduce(
    (total, message) => total + estimateTokens(message.content),
    0
  );
  const completionEstimate = estimateTokens(answer);

  return {
    answered,
    answer: answered ? answer.trim() : '',
    promptTokens: usage?.promptTokens || promptEstimate,
    completionTokens: usage?.completionTokens || completionEstimate,
    usageEstimated: !usage,
  };
}
