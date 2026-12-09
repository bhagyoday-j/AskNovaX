import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireBusinessAdmin } from '../middleware/adminAuth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { normalizeText } from '../services/chunking.js';
import { isCloudinaryConfigured, uploadPdf } from '../services/cloudinary.js';
import {
  countUnansweredQuestions,
  createKnowledgeDocument,
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  listKnowledgeDocuments,
  requeueKnowledgeDocument,
} from '../services/knowledge.js';
import { extractPdfText } from '../services/pdf.js';
import { signAccessToken, verifyPassword } from '../utils/auth.js';

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIMITS = {
  title: 200,
  question: 500,
  answer: 5000,
  text: 200000,
  pdfText: 500000,
  minContent: 20,
};

const loginLimiter = rateLimit({
  max: 10,
  windowMs: 15 * 60 * 1000,
  key: (req) => req.ip,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.uploads.maxBytes, files: 1 },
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
    const email = cleanString(req.body?.email, 320);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return fail(res, 400, 'Email and password are required.');
    }
    if (password.length > 200) {
      return fail(res, 401, 'Invalid email or password.');
    }

    const { rows } = await query(
      `SELECT u.id, u.email, u.password_hash,
              b.id AS business_id, b.name AS business_name, b.status
         FROM users u
         JOIN business_members bm ON bm.user_id = u.id
         JOIN businesses b ON b.id = bm.business_id
        WHERE lower(u.email) = lower($1)
        ORDER BY bm.created_at
        LIMIT 1`,
      [email]
    );

    const user = rows[0];
    const valid = user ? await verifyPassword(password, user.password_hash) : false;
    if (!valid) {
      return fail(res, 401, 'Invalid email or password.');
    }
    if (user.status !== 'active') {
      return fail(res, 403, 'This business is suspended.');
    }

    const token = signAccessToken({ userId: user.id, businessId: user.business_id });
    return res.json({
      token,
      tokenType: 'Bearer',
      expiresIn: Math.floor(config.auth.tokenTtlMs / 1000),
      user: { id: user.id, email: user.email },
      business: { id: user.business_id, name: user.business_name },
    });
  } catch (error) {
    return next(error);
  }
});

router.use(requireBusinessAdmin);

router.get('/me', async (req, res, next) => {
  try {
    const counts = await query(
      `SELECT
         (SELECT count(*)::int FROM documents WHERE business_id = $1) AS documents,
         (SELECT count(*)::int FROM documents WHERE business_id = $1 AND status = 'ready') AS ready_documents,
         (SELECT count(*)::int FROM document_chunks WHERE business_id = $1) AS chunks`,
      [req.admin.businessId]
    );

    return res.json({
      user: { id: req.admin.userId, email: req.admin.email },
      business: { id: req.admin.businessId, name: req.admin.businessName },
      counts: {
        ...counts.rows[0],
        unanswered: await countUnansweredQuestions(req.admin.businessId),
      },
    });
  } catch (error) {
    return next(error);
  }
});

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
    const { rows } = await query(
      `SELECT id, conversation_id, question, created_at
         FROM unanswered_questions
        WHERE business_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [req.admin.businessId]
    );
    return res.json({ questions: rows });
  } catch (error) {
    return next(error);
  }
});

export default router;
