import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireBusinessAdmin } from '../middleware/adminAuth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { businessAnalytics } from '../services/analytics.js';
import { normalizeText } from '../services/chunking.js';
import { isCloudinaryConfigured, uploadPdf } from '../services/cloudinary.js';
import {
  addHumanMessage,
  CONVERSATION_STATUSES,
  getConversation,
  getDashboardStats,
  listConversations,
  markConversationRead,
  releaseConversation,
  reopenConversation,
  resolveConversation,
  takeoverConversation,
} from '../services/conversations.js';
import { publish, replay, subscribe } from '../services/events.js';
import {
  countUnansweredQuestions,
  createKnowledgeDocument,
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  listKnowledgeDocuments,
  requeueKnowledgeDocument,
} from '../services/knowledge.js';
import { extractPdfText } from '../services/pdf.js';
import {
  addAllowedDomain,
  getWidgetSettings,
  removeAllowedDomain,
  updateWidgetSettings,
} from '../services/settings.js';
import { signAccessToken, verifyPassword } from '../utils/auth.js';
import { openSse, sendSse, sendSseRaw, sseHeartbeat } from '../utils/sse.js';

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIMITS = {
  title: 200,
  question: 500,
  answer: 5000,
  text: 200000,
  pdfText: 500000,
  minContent: 20,
  humanMessage: 4000,
  search: 200,
};

const loginLimiter = rateLimit({
  max: config.rateLimit.loginMax,
  windowMs: config.rateLimit.loginWindowMs,
  key: (req) => req.ip,
  message: 'Too many sign-in attempts. Please wait and try again.',
  skipSuccessful: true,
});

const adminLimiter = rateLimit({
  max: config.rateLimit.adminMax,
  windowMs: config.rateLimit.adminWindowMs,
  key: (req) => req.ip,
  message: 'Too many requests. Please slow down.',
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxBytes, files: 1, fields: 10 },
});

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function cleanString(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function positiveInt(value, fallback, max) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

function installSnippet(req, widgetKey) {
  const base = config.publicApiBase || `${req.protocol}://${req.get('host')}`;
  return `<script src="${base}/widget/loader.js" data-widget-key="${widgetKey}" async></script>`;
}

function pdfUpload(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `PDF must be ${Math.floor(config.uploads.maxBytes / (1024 * 1024))} MB or smaller.`,
      });
    }
    return res.status(400).json({ error: 'Invalid upload.' });
  });
}

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = cleanString(req.body?.email, 320).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return fail(res, 400, 'Email and password are required.');
    }
    if (password.length > 200) {
      return fail(res, 401, 'Invalid email or password.');
    }

    const { rows } = await query(
      `SELECT u.id, u.email, u.name, u.password_hash, u.status AS user_status,
              b.id AS business_id, b.name AS business_name, b.status AS business_status
         FROM users u
         JOIN business_members bm ON bm.user_id = u.id
         JOIN businesses b ON b.id = bm.business_id
        WHERE lower(u.email) = $1
        ORDER BY bm.created_at
        LIMIT 1`,
      [email]
    );

    const user = rows[0];
    const valid = user ? await verifyPassword(password, user.password_hash) : false;
    if (!valid) {
      return fail(res, 401, 'Invalid email or password.');
    }
    if (user.user_status !== 'active') {
      return fail(res, 403, 'This account has been disabled.');
    }
    if (user.business_status === 'suspended') {
      return fail(res, 403, 'This business is suspended. Contact platform support.');
    }
    if (user.business_status === 'inactive') {
      return fail(res, 403, 'This business workspace is inactive.');
    }

    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);

    const token = signAccessToken({ userId: user.id, businessId: user.business_id });
    return res.json({
      token,
      tokenType: 'Bearer',
      expiresIn: Math.floor(config.auth.tokenTtlMs / 1000),
      user: { id: user.id, email: user.email, name: user.name },
      business: { id: user.business_id, name: user.business_name },
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', (req, res) => res.status(204).end());

router.use(adminLimiter);
router.use(requireBusinessAdmin);

router.get('/me', async (req, res, next) => {
  try {
    const [counts, settings] = await Promise.all([
      query(
        `SELECT
           (SELECT count(*)::int FROM documents WHERE business_id = $1) AS documents,
           (SELECT count(*)::int FROM documents WHERE business_id = $1 AND status = 'ready') AS ready_documents,
           (SELECT count(*)::int FROM document_chunks WHERE business_id = $1) AS chunks,
           (SELECT count(*)::int FROM conversations
             WHERE business_id = $1 AND status = 'waiting_for_human') AS waiting_for_human`,
        [req.admin.businessId]
      ),
      getWidgetSettings(req.admin.businessId),
    ]);

    return res.json({
      user: { id: req.admin.userId, email: req.admin.email, name: req.admin.name },
      business: { id: req.admin.businessId, name: req.admin.businessName },
      counts: {
        ...counts.rows[0],
        unanswered: await countUnansweredQuestions(req.admin.businessId),
      },
      widget: {
        widgetKey: settings.widgetKey,
        installSnippet: installSnippet(req, settings.widgetKey),
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/stats', async (req, res, next) => {
  try {
    const data = await getDashboardStats(req.admin.businessId);
    return res.json(data);
  } catch (error) {
    return next(error);
  }
});

router.get('/analytics', async (req, res, next) => {
  try {
    return res.json(await businessAnalytics(req.admin.businessId));
  } catch (error) {
    return next(error);
  }
});

router.get('/conversations', async (req, res, next) => {
  try {
    const status = cleanString(req.query.status, 40);
    const mode = cleanString(req.query.mode, 20);
    if (status && !CONVERSATION_STATUSES.includes(status)) {
      return fail(res, 400, 'Unknown conversation status.');
    }
    if (mode && !['ai', 'human'].includes(mode)) {
      return fail(res, 400, 'Unknown handling mode.');
    }

    const result = await listConversations({
      businessId: req.admin.businessId,
      search: cleanString(req.query.q, LIMITS.search),
      status,
      mode,
      page: positiveInt(req.query.page, 1, 100000),
      pageSize: positiveInt(req.query.pageSize, 20, 50),
    });

    return res.json(result);
  } catch (error) {
    return next(error);
  }
});

router.get('/conversations/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const transcript = await getConversation(req.admin.businessId, req.params.id);
    if (!transcript) return fail(res, 404, 'Conversation not found.');
    return res.json(transcript);
  } catch (error) {
    return next(error);
  }
});

router.post('/conversations/:id/takeover', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const conversation = await takeoverConversation({
      businessId: req.admin.businessId,
      conversationId: req.params.id,
      userId: req.admin.userId,
    });
    if (!conversation) return fail(res, 404, 'Conversation not found.');
    return res.json({ status: conversation.status });
  } catch (error) {
    return next(error);
  }
});

router.post('/conversations/:id/release', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const conversation = await releaseConversation({
      businessId: req.admin.businessId,
      conversationId: req.params.id,
      userId: req.admin.userId,
    });
    if (!conversation) return fail(res, 404, 'Conversation not found.');
    return res.json({ status: conversation.status });
  } catch (error) {
    return next(error);
  }
});

router.post('/conversations/:id/resolve', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const conversation = await resolveConversation({
      businessId: req.admin.businessId,
      conversationId: req.params.id,
      userId: req.admin.userId,
    });
    if (!conversation) return fail(res, 404, 'Conversation not found.');
    return res.json({ status: conversation.status });
  } catch (error) {
    return next(error);
  }
});

router.post('/conversations/:id/reopen', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const conversation = await reopenConversation({
      businessId: req.admin.businessId,
      conversationId: req.params.id,
      userId: req.admin.userId,
    });
    if (!conversation) return fail(res, 404, 'Conversation not found.');
    return res.json({ status: conversation.status });
  } catch (error) {
    return next(error);
  }
});

router.post('/conversations/:id/read', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const ok = await markConversationRead(req.admin.businessId, req.params.id);
    if (!ok) return fail(res, 404, 'Conversation not found.');
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

router.post('/conversations/:id/messages', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Conversation not found.');

    const content = cleanString(req.body?.content, LIMITS.humanMessage + 1);
    if (!content) return fail(res, 400, 'Message is required.');
    if (content.length > LIMITS.humanMessage) {
      return fail(res, 400, `Message must be ${LIMITS.humanMessage} characters or fewer.`);
    }
    const clientMessageId =
      typeof req.body?.clientMessageId === 'string' && req.body.clientMessageId.length <= 100
        ? req.body.clientMessageId
        : null;

    const result = await addHumanMessage({
      businessId: req.admin.businessId,
      conversationId: req.params.id,
      userId: req.admin.userId,
      content,
      clientMessageId,
    });

    if (result.notFound) return fail(res, 404, 'Conversation not found.');
    return res.status(result.duplicate ? 200 : 201).json({
      message: result.message,
      conversationStatus: result.status,
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/events', async (req, res, next) => {
  try {
    const rawSince = req.query.since ?? req.get('last-event-id');
    const since = rawSince === undefined || rawSince === '' ? null : Number(rawSince);
    const businessId = req.admin.businessId;

    openSse(res);
    sendSse(res, 'ready', {
      businessId,
      userId: req.admin.userId,
      stats: await getDashboardStats(businessId).then((data) => data.stats),
    });

    // A fresh dashboard connection starts from "now": it already fetches the
    // latest stats and list. Only reconnects (Last-Event-ID) replay the gap.
    if (since !== null && Number.isFinite(since)) {
      for (const item of replay(businessId, since)) {
        sendSseRaw(res, item.id, item.event, item.data);
      }
    }

    const unsubscribe = subscribe(businessId, (item) => {
      if (item.event === 'shutdown') {
        res.end();
        return;
      }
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

/* ----------------------------- Knowledge base ----------------------------- */

router.get('/knowledge', async (req, res, next) => {
  try {
    const documents = await listKnowledgeDocuments(req.admin.businessId);
    return res.json({ documents });
  } catch (error) {
    return next(error);
  }
});

router.post('/knowledge/faq', async (req, res, next) => {
  try {
    const question = cleanString(req.body?.question, LIMITS.question + 1);
    const answer = cleanString(req.body?.answer, LIMITS.answer + 1);
    const requestedTitle = cleanString(req.body?.title, LIMITS.title + 1);

    if (!question) return fail(res, 400, 'Question is required.');
    if (question.length > LIMITS.question) {
      return fail(res, 400, `Question must be ${LIMITS.question} characters or fewer.`);
    }
    if (answer.length < 2) return fail(res, 400, 'Answer is required.');
    if (answer.length > LIMITS.answer) {
      return fail(res, 400, `Answer must be ${LIMITS.answer} characters or fewer.`);
    }
    const title = requestedTitle || question;
    if (title.length > LIMITS.title) {
      return fail(res, 400, `Title must be ${LIMITS.title} characters or fewer.`);
    }

    const document = await createKnowledgeDocument({
      businessId: req.admin.businessId,
      type: 'faq',
      title,
      content: `Question: ${question}\nAnswer: ${answer}`,
      metadata: { question },
    });

    return res.status(201).json({ document });
  } catch (error) {
    return next(error);
  }
});

router.post('/knowledge/text', async (req, res, next) => {
  try {
    const title = cleanString(req.body?.title, LIMITS.title + 1);
    const raw = typeof req.body?.content === 'string' ? req.body.content : '';
    const content = normalizeText(raw);

    if (!title) return fail(res, 400, 'Title is required.');
    if (title.length > LIMITS.title) {
      return fail(res, 400, `Title must be ${LIMITS.title} characters or fewer.`);
    }
    if (content.length < LIMITS.minContent) {
      return fail(res, 400, `Content must be at least ${LIMITS.minContent} characters.`);
    }
    if (content.length > LIMITS.text) {
      return fail(res, 400, `Content must be ${LIMITS.text} characters or fewer.`);
    }

    const document = await createKnowledgeDocument({
      businessId: req.admin.businessId,
      type: 'text',
      title,
      content,
      metadata: { characters: content.length },
    });

    return res.status(201).json({ document });
  } catch (error) {
    return next(error);
  }
});

router.post('/knowledge/pdf', pdfUpload, async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) return fail(res, 400, 'A PDF file is required.');

    const isPdf = file.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
    if (!isPdf) return fail(res, 415, 'Only PDF files are supported.');

    const extracted = await extractPdfText(file.buffer);
    const content = normalizeText(extracted.text);

    if (content.length < LIMITS.minContent) {
      return fail(
        res,
        422,
        'This PDF contains no extractable text. Scanned or image-only PDFs are not supported.'
      );
    }
    if (content.length > LIMITS.pdfText) {
      return fail(res, 413, `Extracted text must be ${LIMITS.pdfText} characters or fewer.`);
    }

    const fallbackTitle = file.originalname.replace(/\.pdf$/i, '').slice(0, LIMITS.title);
    const title = cleanString(req.body?.title, LIMITS.title + 1) || fallbackTitle || 'Uploaded PDF';
    if (title.length > LIMITS.title) {
      return fail(res, 400, `Title must be ${LIMITS.title} characters or fewer.`);
    }

    const documentId = randomUUID();
    let fileUrl = null;
    let cloudinaryStored = false;

    if (isCloudinaryConfigured()) {
      try {
        fileUrl = await uploadPdf(file.buffer, {
          filename: file.originalname,
          documentId,
        });
        cloudinaryStored = Boolean(fileUrl);
      } catch (error) {
        // Text extraction already succeeded, so keep the knowledge usable.
        console.warn('[cloudinary] upload failed:', error.message);
      }
    }

    const document = await createKnowledgeDocument({
      businessId: req.admin.businessId,
      type: 'pdf',
      title,
      content,
      fileUrl,
      metadata: {
        filename: file.originalname.slice(0, 255),
        pages: extracted.pages,
        sizeBytes: file.size,
        cloudinaryStored,
      },
    });

    return res.status(201).json({ document });
  } catch (error) {
    return next(error);
  }
});

router.get('/knowledge/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Document not found.');

    const document = await getKnowledgeDocument(req.admin.businessId, req.params.id);
    if (!document) return fail(res, 404, 'Document not found.');
    return res.json({ document });
  } catch (error) {
    return next(error);
  }
});

router.delete('/knowledge/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Document not found.');

    const deleted = await deleteKnowledgeDocument(req.admin.businessId, req.params.id);
    if (!deleted) return fail(res, 404, 'Document not found.');
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

router.post('/knowledge/:id/reindex', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Document not found.');

    const document = await requeueKnowledgeDocument(req.admin.businessId, req.params.id);
    if (!document) return fail(res, 404, 'Document not found.');
    return res.status(202).json({ document });
  } catch (error) {
    return next(error);
  }
});

router.get('/unanswered', async (req, res, next) => {
  try {
    const page = positiveInt(req.query.page, 1, 100000);
    const pageSize = positiveInt(req.query.pageSize, 20, 100);
    const offset = (page - 1) * pageSize;

    const [rows, total] = await Promise.all([
      query(
        `SELECT uq.id, uq.conversation_id, uq.question, uq.created_at,
                c.visitor_id, c.status AS conversation_status
           FROM unanswered_questions uq
           JOIN conversations c ON c.id = uq.conversation_id AND c.business_id = uq.business_id
          WHERE uq.business_id = $1
          ORDER BY uq.created_at DESC
          LIMIT $2 OFFSET $3`,
        [req.admin.businessId, pageSize, offset]
      ),
      query(
        'SELECT count(*)::int AS total FROM unanswered_questions WHERE business_id = $1',
        [req.admin.businessId]
      ),
    ]);

    return res.json({
      questions: rows.rows,
      pagination: {
        page,
        pageSize,
        total: total.rows[0].total,
        totalPages: Math.max(1, Math.ceil(total.rows[0].total / pageSize)),
      },
    });
  } catch (error) {
    return next(error);
  }
});

/* --------------------------- Widget settings ------------------------------ */

router.get('/settings', async (req, res, next) => {
  try {
    const settings = await getWidgetSettings(req.admin.businessId);
    return res.json({
      settings,
      installSnippet: installSnippet(req, settings.widgetKey),
      apiBase: config.publicApiBase || `${req.protocol}://${req.get('host')}`,
    });
  } catch (error) {
    return next(error);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const settings = await updateWidgetSettings(req.admin.businessId, req.body ?? {});
    publish(req.admin.businessId, 'settings.updated', { widgetKey: settings.widgetKey });
    return res.json({
      settings,
      installSnippet: installSnippet(req, settings.widgetKey),
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/settings/domains', async (req, res, next) => {
  try {
    const domain = await addAllowedDomain(req.admin.businessId, req.body?.domain);
    const settings = await getWidgetSettings(req.admin.businessId);
    publish(req.admin.businessId, 'settings.updated', { widgetKey: settings.widgetKey });
    return res.status(201).json({ domain, settings });
  } catch (error) {
    return next(error);
  }
});

router.delete('/settings/domains/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Domain not found.');

    const removed = await removeAllowedDomain(req.admin.businessId, req.params.id);
    if (!removed) return fail(res, 404, 'Domain not found.');
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

export default router;
