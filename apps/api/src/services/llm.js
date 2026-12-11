import { config } from '../config.js';

export class LlmError extends Error {
  constructor(message, { status = 502, code = 'LLM_ERROR', userMessage } = {}) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
    this.code = code;
    this.userMessage = userMessage;
    this.expose = false;
  }
}

function timeoutError() {
  return new LlmError('LLM provider timed out.', {
    status: 504,
    code: 'LLM_TIMEOUT',
    userMessage: 'The assistant took too long to respond. Please try again.',
  });
}

function abortError() {
  return new LlmError('LLM stream aborted by the client.', {
    status: 499,
    code: 'LLM_ABORTED',
    userMessage: 'The answer was interrupted. Please try again.',
  });
}

/**
 * Providers send a delta either as a plain string or as a list of text parts.
 * Reasoning-only deltas (sent by reasoning models) carry no visible content,
 * so they resolve to an empty string and are never streamed to the visitor.
 */
function deltaText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part.text === 'string') return part.text;
      return '';
    })
    .join('');
}

/**
 * Streams a chat completion from an OpenAI-compatible provider.
 * Calls onToken(text) for each content delta and resolves with token usage
 * when the provider reports it.
 */
export async function streamChat({ messages, onToken, signal }) {
  if (!config.llm.apiKey) {
    throw new LlmError('LLM_API_KEY is not configured.', {
      status: 503,
      code: 'LLM_NOT_CONFIGURED',
      userMessage: 'The assistant is not configured yet. Add LLM_API_KEY to .env.',
    });
  }

  const timeoutSignal = AbortSignal.timeout(config.llm.timeoutMs);
  const requestSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  const body = {
    model: config.llm.model,
    messages,
    stream: true,
    temperature: 0.2,
  };
  if (config.llm.maxTokens > 0) body.max_tokens = config.llm.maxTokens;
  if (config.llm.requestUsage) body.stream_options = { include_usage: true };

  let response;
  try {
    response = await fetch(`${config.llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llm.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: requestSignal,
    });
  } catch (error) {
    if (error.name === 'TimeoutError') throw timeoutError();
    if (error.name === 'AbortError') throw abortError();
    throw new LlmError(`Could not reach LLM provider: ${error.message}`, {
      status: 502,
      code: 'LLM_UNREACHABLE',
      userMessage: 'The assistant is temporarily unavailable. Please try again.',
    });
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    const status = response.status === 429 ? 429 : response.status === 401 ? 502 : 502;
    throw new LlmError(`LLM provider returned ${response.status}: ${detail}`, {
      status,
      code: response.status === 401 ? 'LLM_UNAUTHORIZED' : 'LLM_PROVIDER_ERROR',
      userMessage:
        response.status === 429
          ? 'The assistant is busy right now. Please try again shortly.'
          : 'The assistant is temporarily unavailable. Please try again.',
    });
  }

  if (!response.body) {
    throw new LlmError('LLM provider returned an empty stream.', {
      code: 'LLM_EMPTY_STREAM',
      userMessage: 'The assistant sent an empty response. Please try again.',
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let usage = null;
  let finished = false;
  let contentChars = 0;

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let newlineIndex;
      while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);

        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === '[DONE]') {
          finished = true;
          break;
        }

        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        if (parsed.usage && typeof parsed.usage === 'object') {
          usage = {
            promptTokens: Number(parsed.usage.prompt_tokens) || 0,
            completionTokens: Number(parsed.usage.completion_tokens) || 0,
            totalTokens: Number(parsed.usage.total_tokens) || 0,
          };
        }

        const delta = deltaText(parsed.choices?.[0]?.delta?.content);
        if (delta.length > 0) {
          contentChars += delta.length;
          onToken(delta);
        }
      }
    }
  } catch (error) {
    if (error.name === 'TimeoutError') throw timeoutError();
    if (error.name === 'AbortError') throw abortError();
    throw new LlmError(`LLM stream failed: ${error.message}`, {
      code: 'LLM_STREAM_ERROR',
      userMessage: 'The assistant connection dropped. Please try again.',
    });
  } finally {
    if (finished) reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  // A reasoning model can burn the whole budget on hidden reasoning and finish
  // with no visible text. That is an error, not an "I don't know" answer.
  if (contentChars === 0) {
    throw new LlmError('LLM provider streamed no content.', {
      code: 'LLM_EMPTY_CONTENT',
      userMessage: 'The assistant did not return an answer. Please try again.',
    });
  }

  return { usage };
}
