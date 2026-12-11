import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { originProblem } from '../middleware/security.js';
import { generateGroundedAnswer } from '../services/chat.js';
import {
  createConversation,
  latestHandoverEvent,
  messageRow,
  recordVisitorMessage,
  resumeAiHandling,
} from '../services/conversations.js';
import { publish, replay, subscribe } from '../services/events.js';
import { withKeyLock } from '../services/locks.js';
import {
  buildSources,
  fallbackText,
  fitSourcesToContext,
  recordUnansweredQuestion,
  retrieveKnowledge,
  toCitations,
} from '../services/rag.js';
import { recordChatUsage } from '../services/usage.js';
import { openSse, sendSse, sendSseRaw, sseHeartbeat } from '../utils/sse.js';

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_VISITOR_ID = 100;

const messageLimiter = rateLimit({
  max: config.rateLimit.max,
  windowMs: config.rateLimit.windowMs,
  key: (req) => `${req.ip}:${req.body?.widgetKey ?? 'unknown'}`,
});

const configLimiter = rateLimit({
  max: 120,
  windowMs: 60_000,
  key: (req) => req.ip,
});

const handoverLimiter = rateLimit({
  max: config.rateLimit.handoverMax,
  windowMs: config.rateLimit.windowMs,
  key: (req) => `${req.ip}:${req.body?.conversationId ?? 'unknown'}`,
  message: 'Too many handover requests. Please wait a moment.',
});

const eventsLimiter = rateLimit({
  max: 30,
  windowMs: 60_000,
  key: (req) => req.ip,
});

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

async function loadWidget(widgetKey) {
  if (typeof widgetKey !== 'string' || !widgetKey.trim() || widgetKey.length > 200) return null;

  const { rows } = await query(
    `SELECT b.id AS business_id, b.name, b.status,
            wc.widget_key, wc.greeting, wc.appearance, wc.handover_enabled,
            wc.display_name, wc.launcher_position
       FROM widget_configs wc
       JOIN businesses b ON b.id = wc.business_id
      WHERE wc.widget_key = $1`,
    [widgetKey.trim()]
  );
  if (!rows[0]) return null;

  const domains = await query(
    'SELECT domain FROM allowed_domains WHERE business_id = $1',
    [rows[0].business_id]
  );

  return { ...rows[0], domains: domains.rows.map((row) => row.domain) };
}

function primaryColorOf(appearance) {
  const value = appearance && typeof appearance === 'object' ? appearance.primaryColor : null;
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#6a5fc1';
}

/** Loads a conversation only when it belongs to the widget's business and visitor. */
async function loadConversation({ widget, conversationId, visitorId }) {
  const { rows } = await query(
    `SELECT id, business_id, visitor_id, status, assigned_user_id,
            admin_unread_count, human_requested_at, resolved_at, created_at, last_message_at
       FROM conversations
      WHERE id = $1 AND business_id = $2`,
    [conversationId, widget.business_id]
  );
  const conversation = rows[0];
  if (!conversation) return { error: 'Conversation not found.', status: 404 };
  if (visitorId && conversation.visitor_id !== visitorId) {
    return { error: 'Conversation not found.', status: 404 };
  }
  return { conversation };
}

function originBlocked(req, res, widget) {
  const blocked = originProblem(req, {
    domains: widget.domains,
    allowMissing: config.security.allowMissingWidgetOrigin,
  });
  if (blocked) {
    fail(res, 403, blocked);
    return true;
  }
  return false;
}

async function requestHuman({ widget, conversation, reason, question = null }) {
  if (!widget.handover_enabled) return null;

  const { rows } = await query(
    `UPDATE conversations
        SET status = CASE WHEN status = 'ai_active' THEN 'waiting_for_human' ELSE status END,
            human_requested_at = COALESCE(human_requested_at, now()),
            updated_at = now()
      WHERE id = $1 AND business_id = $2 AND status IN ('ai_active', 'waiting_for_human')
      RETURNING status, human_requested_at`,
    [conversation.id, widget.business_id]
  );
  if (!rows[0]) return null;

  await query(
    `INSERT INTO handover_events (conversation_id, business_id, event)
     VALUES ($1, $2, $3)`,
    [conversation.id, widget.business_id, reason]
  );

  publish(widget.business_id, 'handover.requested', {
    conversationId: conversation.id,
    status: rows[0].status,
    mode: 'human',
    reason,
    question: question ? String(question).slice(0, 500) : null,
    visitorId: conversation.visitor_id,
  });

  return rows[0];
}

async function saveAssistantMessage({
  conversationId,
  businessId,
  content,
  citations,
  latencyMs,
  promptTokens = 0,
  completionTokens = 0,
  usageEstimated = true,
}) {
  const saved = await query(
    `INSERT INTO messages (conversation_id, business_id, role, content, citations, tokens, latency_ms)
     VALUES ($1, $2, 'assistant', $3, $4, $5, $6)
     RETURNING *`,
    [
      conversationId,
      businessId,
      content,
      JSON.stringify(citations),
      promptTokens + completionTokens,
      latencyMs,
    ]
  );

  await recordChatUsage({
    businessId,
    conversationId,
    messageId: saved.rows[0].id,
    promptTokens,
    completionTokens,
    model: config.llm.model,
    source: 'widget',
    estimated: usageEstimated,
  });

  return messageRow(saved.rows[0]);
}

const HUMAN_NOTICE_ACTIVE = 'A member of our team will reply here shortly.';
const HUMAN_NOTICE_REQUESTED =
  'Thanks, your message has been sent to our team. A teammate will reply here shortly.';

function humanNotice(status) {
  return status === 'human_active' ? HUMAN_NOTICE_ACTIVE : HUMAN_NOTICE_REQUESTED;
}

/**
 * Who owns the next reply. The AI keeps answering a conversation that was
 * auto-escalated after a knowledge-base miss; it stays quiet only when a human
 * has taken over or the visitor explicitly asked for a person.
 */
async function conversationMode(businessId, conversation) {
  if (conversation.status === 'ai_active') return 'ai';
  if (conversation.status !== 'waiting_for_human') return 'human';

  const lastEvent = await latestHandoverEvent({
    businessId,
    conversationId: conversation.id,
  });
  return lastEvent === 'visitor_requested_human' ? 'human' : 'ai';
}

function streamMode(res, conversationId, status, mode) {
  sendSse(res, 'mode', {
    conversationId,
    status,
    mode,
    humanRequested: status === 'waiting_for_human',
  });
  return mode;
}

/**
 * Ends a turn that a human owns. A notice token is always sent so the widget
 * never closes the assistant bubble empty and the visitor knows what happens next.
 */
function streamHumanReply(res, { conversationId, visitorId, status, messageId }) {
  openSse(res);
  sendSse(res, 'meta', { conversationId, visitorId, mode: 'human' });
  streamMode(res, conversationId, status, 'human');
  sendSse(res, 'token', { text: humanNotice(status) });
  sendSse(res, 'done', {
    conversationId,
    answered: false,
    mode: 'human',
    messageId,
  });
  return res.end();
}

router.get('/config', configLimiter, async (req, res, next) => {
  try {
    const widgetKey = String(req.query.key || '').trim();
    if (!widgetKey) return fail(res, 400, 'Missing widget key.');

    const widget = await loadWidget(widgetKey);
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');
    if (originBlocked(req, res, widget)) return undefined;

    res.set('Vary', 'Origin');
    return res.json({
      businessName: widget.name,
      displayName: widget.display_name || widget.name,
      greeting: widget.greeting,
      primaryColor: primaryColorOf(widget.appearance),
      launcherPosition: widget.launcher_position,
      appearance: {
        primaryColor: primaryColorOf(widget.appearance),
        launcherPosition: widget.launcher_position,
      },
      handoverEnabled: widget.handover_enabled,
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/history', configLimiter, async (req, res, next) => {
  try {
    const widgetKey = String(req.query.key || '').trim();
    const conversationId = String(req.query.conversationId || '');
    const visitorId = String(req.query.visitorId || '');
    if (!widgetKey) return fail(res, 400, 'Missing widget key.');
    if (!isUuid(conversationId)) return fail(res, 400, 'Invalid conversation id.');
    if (!visitorId) return fail(res, 400, 'Missing visitor id.');

    const widget = await loadWidget(widgetKey);
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');
    if (originBlocked(req, res, widget)) return undefined;

    const loaded = await loadConversation({ widget, conversationId, visitorId });
    if (loaded.error) return fail(res, loaded.status, loaded.error);

    const { rows } = await query(
      `SELECT * FROM messages
        WHERE conversation_id = $1 AND business_id = $2
        ORDER BY created_at DESC
        LIMIT 100`,
      [conversationId, widget.business_id]
    );

    return res.json({
      conversationId,
      status: loaded.conversation.status,
      messages: rows.reverse().map(messageRow),
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/messages', messageLimiter, async (req, res, next) => {
  const body = req.body ?? {};
  const widgetKey = typeof body.widgetKey === 'string' ? body.widgetKey.trim() : '';
  const rawMessage = typeof body.message === 'string' ? body.message : '';
  const message = rawMessage.trim();
  const clientMessageId =
    typeof body.clientMessageId === 'string' && body.clientMessageId.length <= 100
      ? body.clientMessageId
      : null;

  if (!widgetKey) return fail(res, 400, 'Missing widget key.');
  if (!message) return fail(res, 400, 'Message is required.');
  if (message.length > MAX_MESSAGE_LENGTH) {
    return fail(res, 400, `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
  }

  try {
    const widget = await loadWidget(widgetKey);
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');
    if (originBlocked(req, res, widget)) return undefined;

    const suppliedVisitorId =
      typeof body.visitorId === 'string' ? body.visitorId.trim().slice(0, MAX_VISITOR_ID) : '';
    const visitorId = suppliedVisitorId || randomUUID();

    let conversationId = null;
    let conversation = null;

    if (body.conversationId) {
      if (!isUuid(body.conversationId)) return fail(res, 400, 'Invalid conversation id.');
      conversationId = body.conversationId;
    } else {
      conversation = await createConversation({ businessId: widget.business_id, visitorId });
      conversationId = conversation.id;
    }

    const recorded = await recordVisitorMessage({
      businessId: widget.business_id,
      conversationId,
      visitorId: suppliedVisitorId || null,
      content: message,
      clientMessageId,
    });

    if (recorded.notFound) return fail(res, 404, 'Conversation not found.');
    if (recorded.forbidden) return fail(res, 403, 'Conversation not found.');

    conversation = recorded.conversation;
    if (!recorded.duplicate) {
      publish(widget.business_id, 'message.created', {
        conversationId,
        status: conversation.status,
        mode: conversation.status === 'ai_active' ? 'ai' : 'human',
        message: recorded.message,
        visitorId,
      });
    }

    // A retried request must never produce a second AI answer: if a reply
    // already exists for this visitor message, replay it.
    if (recorded.duplicate) {
      const { rows } = await query(
        `SELECT * FROM messages
          WHERE conversation_id = $1 AND business_id = $2
            AND role = 'assistant' AND created_at >= $3
          ORDER BY created_at
          LIMIT 1`,
        [conversationId, widget.business_id, recorded.message.createdAt]
      );
      if (rows[0]) {
        const citations = Array.isArray(rows[0].citations) ? rows[0].citations : [];
        const answered = citations.length > 0;
        openSse(res);
        sendSse(res, 'meta', { conversationId, visitorId });
        sendSse(res, 'sources', { sources: citations, answered });
        sendSse(res, 'token', { text: rows[0].content });
        if (!answered) sendSse(res, 'noanswer', { message: rows[0].content, answered: false });
        sendSse(res, 'done', {
          conversationId,
          messageId: rows[0].id,
          answered,
          replayed: true,
          mode: 'ai',
        });
        return res.end();
      }
    }

    res.set('Vary', 'Origin');

    if ((await conversationMode(widget.business_id, conversation)) === 'human') {
      return streamHumanReply(res, {
        conversationId,
        visitorId,
        status: conversation.status,
        messageId: recorded.message.id,
      });
    }

    if (!config.llm.apiKey) {
      return fail(
        res,
        503,
        'The assistant is not configured yet. Add LLM_API_KEY to .env and restart the server.'
      );
    }

    // Retrieval happens before the stream opens so a failure is a normal HTTP
    // error the widget can retry, not a stream that dies mid-answer.
    let sources;
    try {
      const chunks = await retrieveKnowledge(widget.business_id, message);
      sources = fitSourcesToContext(buildSources(chunks));
    } catch (error) {
      console.error('[rag] knowledge retrieval failed:', error.message);
      return fail(res, 503, 'Knowledge search is temporarily unavailable. Please try again.');
    }

    return await withKeyLock(`chat:${conversationId}`, async () => {
      // Re-check under the lock: a human may have taken over meanwhile.
      const current = await query(
        `SELECT status FROM conversations WHERE id = $1 AND business_id = $2`,
        [conversationId, widget.business_id]
      );
      const status = current.rows[0]?.status;
      if (!status) return fail(res, 404, 'Conversation not found.');

      if ((await conversationMode(widget.business_id, { id: conversationId, status })) === 'human') {
        return streamHumanReply(res, {
          conversationId,
          visitorId,
          status,
          messageId: recorded.message.id,
        });
      }

      openSse(res);
      sendSse(res, 'meta', { conversationId, visitorId, mode: 'ai' });

      const startedAt = Date.now();
      const citations = toCitations(sources);
      const controller = new AbortController();
      let finished = false;
      res.on('close', () => {
        if (!finished) controller.abort();
      });

      const noAnswerText = fallbackText(widget.handover_enabled);

      try {
        if (sources.length === 0) {
          sendSse(res, 'sources', { sources: [], answered: false });
          sendSse(res, 'token', { text: noAnswerText });

          const saved = await saveAssistantMessage({
            conversationId,
            businessId: widget.business_id,
            content: noAnswerText,
            citations: [],
            latencyMs: Date.now() - startedAt,
          });
          await recordUnansweredQuestion({
            businessId: widget.business_id,
            conversationId,
            question: message,
          });

          let handover = null;
          if (widget.handover_enabled) {
            handover = await requestHuman({
              widget,
              conversation: { ...conversation, id: conversationId },
              reason: 'ai_could_not_answer',
              question: message,
            });
          }
          if (handover) {
            sendSse(res, 'handover', {
              status: handover.status,
              mode: 'human',
              reason: 'ai_could_not_answer',
            });
          }

          finished = true;
          sendSse(res, 'done', {
            conversationId,
            messageId: saved.id,
            answered: false,
            mode: handover ? 'human' : 'ai',
            handoverRequested: Boolean(handover),
            latencyMs: Date.now() - startedAt,
          });
          return res.end();
        }

        sendSse(res, 'sources', { sources: citations, answered: true });

        let streamed = '';
        const result = await generateGroundedAnswer({
          widget,
          sources,
          conversationId,
          businessId: widget.business_id,
          signal: controller.signal,
          onToken: (text) => {
            streamed += text;
            sendSse(res, 'token', { text });
          },
        });

        if (!result.answered) {
          sendSse(res, 'noanswer', { message: noAnswerText, answered: false });
          const saved = await saveAssistantMessage({
            conversationId,
            businessId: widget.business_id,
            content: noAnswerText,
            citations: [],
            latencyMs: Date.now() - startedAt,
            promptTokens: result.promptTokens,
            completionTokens: result.completionTokens,
            usageEstimated: result.usageEstimated,
          });
          await recordUnansweredQuestion({
            businessId: widget.business_id,
            conversationId,
            question: message,
          });

          let handover = null;
          if (widget.handover_enabled) {
            handover = await requestHuman({
              widget,
              conversation: { ...conversation, id: conversationId },
              reason: 'ai_could_not_answer',
              question: message,
            });
          }
          if (handover) {
            sendSse(res, 'handover', {
              status: handover.status,
              mode: 'human',
              reason: 'ai_could_not_answer',
            });
          }

          finished = true;
          sendSse(res, 'done', {
            conversationId,
            messageId: saved.id,
            answered: false,
            mode: handover ? 'human' : 'ai',
            handoverRequested: Boolean(handover),
            latencyMs: Date.now() - startedAt,
          });
          return res.end();
        }

        const saved = await saveAssistantMessage({
          conversationId,
          businessId: widget.business_id,
          content: result.answer || streamed,
          citations,
          latencyMs: Date.now() - startedAt,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          usageEstimated: result.usageEstimated,
        });

        publish(widget.business_id, 'message.created', {
          conversationId,
          status: 'ai_active',
          mode: 'ai',
          message: saved,
          visitorId,
        });

        // The AI could answer after all, so the escalation is over.
        if (status === 'waiting_for_human') {
          const resumed = await resumeAiHandling({
            businessId: widget.business_id,
            conversationId,
          });
          if (resumed) {
            publish(widget.business_id, 'conversation.updated', {
              conversationId,
              status: 'ai_active',
              mode: 'ai',
              reason: 'ai_resumed',
            });
          }
        }

        finished = true;
        sendSse(res, 'done', {
          conversationId,
          messageId: saved.id,
          answered: true,
          mode: 'ai',
          latencyMs: Date.now() - startedAt,
          sources: citations,
        });
        return res.end();
      } catch (error) {
        finished = true;
        if (error.code === 'LLM_ABORTED' && res.destroyed) return undefined;

        console.error('[chat]', error.message);
        if (!res.writableEnded) {
          sendSse(res, 'error', {
            error:
              error.userMessage ||
              'The assistant is temporarily unavailable. Please try again.',
          });
          res.end();
        }
        return undefined;
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/handover', handoverLimiter, async (req, res, next) => {
  try {
    const body = req.body ?? {};
    const widgetKey = typeof body.widgetKey === 'string' ? body.widgetKey.trim() : '';
    const suppliedConversationId =
      typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
    const visitorId = typeof body.visitorId === 'string' ? body.visitorId.trim() : '';

    if (!widgetKey) return fail(res, 400, 'Missing widget key.');
    if (!visitorId || visitorId.length > MAX_VISITOR_ID) {
      return fail(res, 400, 'Missing or invalid visitor id.');
    }

    const widget = await loadWidget(widgetKey);
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');
    if (originBlocked(req, res, widget)) return undefined;
    if (!widget.handover_enabled) {
      return fail(res, 403, 'Human handover is not available for this business.');
    }

    let conversation;
    if (suppliedConversationId) {
      if (!isUuid(suppliedConversationId)) return fail(res, 400, 'Invalid conversation id.');
      const loaded = await loadConversation({
        widget,
        conversationId: suppliedConversationId,
        visitorId,
      });
      if (loaded.error) return fail(res, loaded.status, loaded.error);
      conversation = loaded.conversation;
    } else {
      conversation = await createConversation({ businessId: widget.business_id, visitorId });
    }

    if (conversation.status === 'closed') {
      return fail(res, 409, 'This conversation is resolved. Send a new message to reopen it.');
    }
    if (conversation.status === 'human_active') {
      return res.json({ status: 'human_active', mode: 'human', conversationId: conversation.id });
    }

    const updated = await requestHuman({
      widget,
      conversation,
      reason: 'visitor_requested_human',
    });

    return res.json({
      status: updated?.status || conversation.status,
      mode: 'human',
      conversationId: conversation.id,
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/events', eventsLimiter, async (req, res, next) => {
  try {
    const widgetKey = String(req.query.key || '').trim();
    const conversationId = String(req.query.conversationId || '');
    const visitorId = String(req.query.visitorId || '');
    if (!widgetKey || !isUuid(conversationId) || !visitorId) {
      return fail(res, 400, 'Missing widget key, conversation id or visitor id.');
    }

    const widget = await loadWidget(widgetKey);
    if (!widget) return fail(res, 404, 'Unknown widget key.');
    if (widget.status !== 'active') return fail(res, 403, 'This widget is suspended.');
    if (originBlocked(req, res, widget)) return undefined;

    const loaded = await loadConversation({ widget, conversationId, visitorId });
    if (loaded.error) return fail(res, loaded.status, loaded.error);

    const lastEventId = Number(
      req.get('last-event-id') || req.query.lastEventId || 0
    );

    res.set('Vary', 'Origin');
    openSse(res);
    sendSse(res, 'ready', {
      conversationId,
      status: loaded.conversation.status,
      mode: await conversationMode(widget.business_id, loaded.conversation),
    });

    for (const item of replay(widget.business_id, lastEventId)) {
      if (item.conversationId !== conversationId) continue;
      sendSseRaw(res, item.id, item.event, item.data);
    }

    const unsubscribe = subscribe(widget.business_id, (item) => {
      if (item.event === 'shutdown') {
        res.end();
        return;
      }
      if (item.conversationId !== conversationId) return;
      sendSseRaw(res, item.id, item.event, item.data);
    });

    if (!unsubscribe) {
      sendSse(res, 'error', { error: 'Too many live connections. Please try again.' });
      return res.end();
    }

    const heartbeat = setInterval(() => sseHeartbeat(res), config.security.sseHeartbeatMs);
    heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });

    return undefined;
  } catch (error) {
    return next(error);
  }
});

export default router;
