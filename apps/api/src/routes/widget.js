import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { streamChat } from '../services/llm.js';
import {
  buildContextBlock,
  buildGroundedPrompt,
  buildSources,
  NO_ANSWER_MARKER,
  NO_ANSWER_TEXT,
  recordUnansweredQuestion,
  retrieveKnowledge,
  toCitations,
} from '../services/rag.js';
import { isOriginAllowed } from '../utils/origin.js';
import { createSentinelFilter } from '../utils/sentinel.js';
import { openSse, sendSse } from '../utils/sse.js';

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_LENGTH = 2000;

const messageLimiter = rateLimit({
  max: config.rateLimit.max,
  windowMs: config.rateLimit.windowMs,
  key: (req) => `${req.ip}:${req.body?.widgetKey ?? 'unknown'}`,
});

function fail(res, status, error) {
  return res.status(status).json({ error });
}

async function loadWidget(widgetKey) {
  const { rows } = await query(
    `SELECT b.id AS business_id, b.name, b.status,
            wc.widget_key, wc.greeting, wc.appearance, wc.handover_enabled
       FROM widget_configs wc
       JOIN businesses b ON b.id = wc.business_id
      WHERE wc.widget_key = $1`,
    [widgetKey]
  );
  if (!rows[0]) return null;

  const domains = await query(
    'SELECT domain FROM allowed_domains WHERE business_id = $1',
    [rows[0].business_id]
  );

  return { ...rows[0], domains: domains.rows.map((row) => row.domain) };
}

function originError(req, widget) {
  const origin = req.get('origin');
  if (!origin) {
    return config.isDev ? null : 'Missing Origin header.';
  }
  if (!isOriginAllowed(origin, widget.domains)) {
    return 'This website is not allowed to use this widget.';
  }
  return null;
}

async function saveAssistantMessage({
  conversationId,
  businessId,
  content,
  citations,
  latencyMs,
}) {
  const tokens = Math.ceil(content.length / 4);
  const saved = await query(
    `INSERT INTO messages (conversation_id, business_id, role, content, citations, tokens, latency_ms)
     VALUES ($1, $2, 'assistant', $3, $4, $5, $6)
     RETURNING id`,
    [conversationId, businessId, content, JSON.stringify(citations), tokens, latencyMs]
  );

  await query(
    `INSERT INTO usage_logs (business_id, type, tokens) VALUES ($1, 'chat', $2)`,
    [businessId, tokens]
  );

  return { messageId: saved.rows[0].id, tokens };
}

router.get('/config', async (req, res, next) => {
  try {
    const widgetKey = String(req.query.key || '').trim();
    if (!widgetKey) return fail(res, 400, 'Missing widget key.');

    const widget = await loadWidget(widgetKey);
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');

    const blocked = originError(req, widget);
    if (blocked) return fail(res, 403, blocked);

    res.set('Vary', 'Origin');
    return res.json({
      businessName: widget.name,
      greeting: widget.greeting,
      appearance: widget.appearance,
      handoverEnabled: widget.handover_enabled,
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/messages', messageLimiter, async (req, res, next) => {
  let streaming = false;
  let finished = false;
  let controller = null;

  try {
    const { widgetKey, message, conversationId, visitorId } = req.body ?? {};

    if (typeof widgetKey !== 'string' || !widgetKey.trim()) {
      return fail(res, 400, 'Missing widget key.');
    }
    if (typeof message !== 'string' || !message.trim()) {
      return fail(res, 400, 'Message is required.');
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return fail(res, 400, `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
    }
    if (!config.llm.apiKey) {
      return fail(
        res,
        503,
        'The assistant is not configured yet. Add LLM_API_KEY to .env and restart the server.'
      );
    }

    const widget = await loadWidget(widgetKey.trim());
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');

    const blocked = originError(req, widget);
    if (blocked) return fail(res, 403, blocked);

    let activeConversationId = null;
    if (conversationId) {
      if (typeof conversationId !== 'string' || !UUID_RE.test(conversationId)) {
        return fail(res, 400, 'Invalid conversation id.');
      }
      const existing = await query(
        `SELECT id FROM conversations
          WHERE id = $1 AND business_id = $2 AND status <> 'closed'`,
        [conversationId, widget.business_id]
      );
      if (existing.rowCount === 0) {
        return fail(res, 404, 'Conversation not found.');
      }
      activeConversationId = conversationId;
    } else {
      const visitor =
        typeof visitorId === 'string' && visitorId.trim().length > 0
          ? visitorId.trim().slice(0, 100)
          : randomUUID();
      const created = await query(
        `INSERT INTO conversations (business_id, visitor_id)
         VALUES ($1, $2) RETURNING id`,
        [widget.business_id, visitor]
      );
      activeConversationId = created.rows[0].id;
    }

    const userText = message.trim();
    await query(
      `INSERT INTO messages (conversation_id, business_id, role, content)
       VALUES ($1, $2, 'visitor', $3)`,
      [activeConversationId, widget.business_id, userText]
    );
    await query('UPDATE conversations SET updated_at = now() WHERE id = $1', [
      activeConversationId,
    ]);

    // Retrieve first so a knowledge search failure is a normal HTTP error, not
    // an SSE stream that dies before producing tokens.
    let sources;
    try {
      const chunks = await retrieveKnowledge(widget.business_id, userText);
      sources = buildSources(chunks);
    } catch (error) {
      console.error('[rag] knowledge retrieval failed:', error.message);
      return fail(
        res,
        503,
        'Knowledge search is temporarily unavailable. Please try again.'
      );
    }

    const history = await query(
      `SELECT role, content FROM messages
        WHERE conversation_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [activeConversationId]
    );

    const llmMessages = [
      {
        role: 'system',
        content: `${buildGroundedPrompt(widget)}\n\n${buildContextBlock(sources)}`,
      },
      ...history.rows.reverse().map((row) => ({
        role: row.role === 'visitor' ? 'user' : 'assistant',
        content: row.content,
      })),
    ];

    res.set('Vary', 'Origin');
    openSse(res);
    streaming = true;
    sendSse(res, 'meta', { conversationId: activeConversationId });

    const startedAt = Date.now();
    const citations = toCitations(sources);

    if (sources.length === 0) {
      sendSse(res, 'sources', { sources: [], answered: false });
      sendSse(res, 'token', { text: NO_ANSWER_TEXT });

      const saved = await saveAssistantMessage({
        conversationId: activeConversationId,
        businessId: widget.business_id,
        content: NO_ANSWER_TEXT,
        citations: [],
        latencyMs: Date.now() - startedAt,
      });
      await recordUnansweredQuestion({
        businessId: widget.business_id,
        conversationId: activeConversationId,
        question: userText,
      });

      finished = true;
      sendSse(res, 'done', {
        conversationId: activeConversationId,
        messageId: saved.messageId,
        tokens: saved.tokens,
        latencyMs: Date.now() - startedAt,
        answered: false,
      });
      return res.end();
    }

    sendSse(res, 'sources', { sources: citations, answered: true });

    controller = new AbortController();
    res.on('close', () => {
      if (!finished) controller.abort();
    });

    let answer = '';
    const filter = createSentinelFilter(NO_ANSWER_MARKER, (text) => {
      answer += text;
      sendSse(res, 'token', { text });
    });

    await streamChat({
      messages: llmMessages,
      signal: controller.signal,
      onToken: (text) => filter.push(text),
    });
    filter.finish();

    const answered = !filter.noAnswer && answer.trim().length > 0;

    if (!answered) {
      sendSse(res, 'noanswer', { message: NO_ANSWER_TEXT, answered: false });
      const saved = await saveAssistantMessage({
        conversationId: activeConversationId,
        businessId: widget.business_id,
        content: NO_ANSWER_TEXT,
        citations: [],
        latencyMs: Date.now() - startedAt,
      });
      await recordUnansweredQuestion({
        businessId: widget.business_id,
        conversationId: activeConversationId,
        question: userText,
      });

      finished = true;
      sendSse(res, 'done', {
        conversationId: activeConversationId,
        messageId: saved.messageId,
        tokens: saved.tokens,
        latencyMs: Date.now() - startedAt,
        answered: false,
      });
      return res.end();
    }

    const finalAnswer = answer.trim();
    const saved = await saveAssistantMessage({
      conversationId: activeConversationId,
      businessId: widget.business_id,
      content: finalAnswer,
      citations,
      latencyMs: Date.now() - startedAt,
    });

    finished = true;
    sendSse(res, 'done', {
      conversationId: activeConversationId,
      messageId: saved.messageId,
      tokens: saved.tokens,
      latencyMs: Date.now() - startedAt,
      answered: true,
      sources: citations,
    });
    return res.end();
  } catch (error) {
    finished = true;
    console.error('[chat]', error.message);

    if (streaming && !res.writableEnded) {
      sendSse(res, 'error', {
        error:
          error.userMessage ||
          'The assistant is temporarily unavailable. Please try again.',
      });
      res.end();
      return;
    }

    return next(error);
  }
});

export default router;
