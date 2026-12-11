import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const BUSINESS_ID = '00000000-0000-4000-8000-000000000001';
const WIDGET_KEY = 'demo-widget-key';
const DEMO_ADMIN_ID = '00000000-0000-4000-8000-000000000011';
const DEMO_ADMIN_EMAIL = 'admin@demo.test';

const CONTOSO_ID = '00000000-0000-4000-8000-000000000002';
const CONTOSO_WIDGET_KEY = 'contoso-widget-key';
const CONTOSO_ADMIN_ID = '00000000-0000-4000-8000-000000000012';
const CONTOSO_ADMIN_EMAIL = 'admin@contoso.test';

const SUPER_ADMIN_ID = '00000000-0000-4000-8000-000000000021';
const SUPER_ADMIN_EMAIL = process.env.SEED_SUPER_ADMIN_EMAIL || 'super@asknovax.test';

const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'demo1234';
const SEED_SUPER_ADMIN_PASSWORD =
  process.env.SEED_SUPER_ADMIN_PASSWORD || SEED_ADMIN_PASSWORD;
const scrypt = promisify(scryptCallback);

// Matches the password format used by apps/api/src/utils/auth.js.
async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

async function upsertAdmin(client, { id, email, passwordHash }) {
  await client.query(
    `INSERT INTO users (id, email, password_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE
     SET email = EXCLUDED.email,
         password_hash = EXCLUDED.password_hash`,
    [id, email, passwordHash]
  );
}

async function upsertSuperAdmin(client, { id, email, passwordHash }) {
  await client.query(
    `INSERT INTO users (id, email, password_hash, platform_role, name)
     VALUES ($1, $2, $3, 'super_admin', 'Platform Admin')
     ON CONFLICT (id) DO UPDATE
     SET email = EXCLUDED.email,
         password_hash = EXCLUDED.password_hash,
         platform_role = 'super_admin'`,
    [id, email, passwordHash]
  );
}

async function upsertMembership(client, businessId, userId) {
  await client.query(
    `INSERT INTO business_members (business_id, user_id, role)
     VALUES ($1, $2, 'business_admin')
     ON CONFLICT (business_id, user_id) DO NOTHING`,
    [businessId, userId]
  );
}

async function upsertWidget(client, businessId, widgetKey, greeting) {
  await client.query(
    `INSERT INTO widget_configs (business_id, widget_key, greeting, appearance)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (business_id) DO UPDATE
     SET widget_key = EXCLUDED.widget_key,
         greeting = EXCLUDED.greeting,
         appearance = EXCLUDED.appearance`,
    [businessId, widgetKey, greeting, JSON.stringify({ primaryColor: '#4f46e5' })]
  );
}

async function allowDomains(client, businessId, domains) {
  for (const domain of domains) {
    await client.query(
      `INSERT INTO allowed_domains (business_id, domain)
       VALUES ($1, $2)
       ON CONFLICT (business_id, domain) DO NOTHING`,
      [businessId, domain]
    );
  }
}

// Demo knowledge so a fresh install has a working RAG corpus: the ingestion
// worker embeds these into document_chunks as soon as the API is running.
const DEMO_DOCUMENTS = [
  {
    title: 'What is the return policy?',
    question: 'What is the return policy?',
    content:
      'Returns are accepted within 30 days of delivery. Items must be unused and returned in their original packaging. Refunds are issued to the original payment method within 5 business days after the returned item arrives at our warehouse. To start a return, email support@demo.test with your order number.',
  },
  {
    title: 'How long does shipping take?',
    question: 'How long does shipping take?',
    content:
      'Standard shipping takes 3 to 5 business days and is free on orders over $75. Express shipping takes 1 to 2 business days and costs $12.99. We currently ship within the United States only, and every order includes tracking by email.',
  },
  {
    title: 'What warranty is included?',
    question: 'What warranty is included?',
    content:
      'Every device includes a 12-month limited warranty covering manufacturing defects. Accident damage and water damage are not covered. Extended coverage up to 36 months can be purchased at checkout, and warranty claims are handled by email at support@demo.test.',
  },
  {
    title: 'How much does the Atlas robot cost?',
    question: 'How much does the Atlas robot cost?',
    content:
      'The Atlas robot costs $1,299 and includes one battery and a charging dock. A spare battery costs $149. All prices are in US dollars and exclude sales tax.',
  },
  {
    title: 'Is the Atlas robot suitable for warehouse use?',
    question: 'Is the Atlas robot suitable for warehouse use?',
    content:
      'The Atlas robot is designed for light warehouse work such as inventory scanning and moving boxes up to 20 kg. It is not rated for outdoor use or for lifting pallets.',
  },
];

async function seedDemoKnowledge(client) {
  let queued = 0;

  for (const doc of DEMO_DOCUMENTS) {
    const { rows } = await client.query(
      `INSERT INTO documents (business_id, type, title, content, metadata, status)
       SELECT $1, 'faq', $2, $3, $4::jsonb, 'pending'
        WHERE NOT EXISTS (
          SELECT 1 FROM documents WHERE business_id = $1 AND title = $2
        )
       RETURNING id`,
      [BUSINESS_ID, doc.title, doc.content, JSON.stringify({ question: doc.question })]
    );

    // Re-running the seed must not duplicate documents or requeue ingestion.
    if (!rows[0]) continue;

    await client.query('INSERT INTO ingestion_jobs (document_id) VALUES ($1)', [rows[0].id]);
    queued += 1;
  }

  return queued;
}

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const demoPasswordHash = await hashPassword(SEED_ADMIN_PASSWORD);
    const contosoPasswordHash = await hashPassword(SEED_ADMIN_PASSWORD);

    await client.query(
      `INSERT INTO businesses (id, name, status)
       VALUES ($1, $2, 'active')
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = 'active'`,
      [BUSINESS_ID, 'AskNovaX Demo Store']
    );
    await upsertWidget(client, BUSINESS_ID, WIDGET_KEY, 'Hi! Ask me anything about the demo store.');
    await allowDomains(client, BUSINESS_ID, ['http://localhost:3000', 'http://127.0.0.1:3000']);

    await upsertAdmin(client, {
      id: DEMO_ADMIN_ID,
      email: DEMO_ADMIN_EMAIL,
      passwordHash: demoPasswordHash,
    });
    await upsertMembership(client, BUSINESS_ID, DEMO_ADMIN_ID);

    await client.query(
      `INSERT INTO businesses (id, name, status)
       VALUES ($1, $2, 'active')
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = 'active'`,
      [CONTOSO_ID, 'Contoso Bikes']
    );
    await upsertWidget(client, CONTOSO_ID, CONTOSO_WIDGET_KEY, 'Hi! Ask me about Contoso Bikes.');
    await allowDomains(client, CONTOSO_ID, ['http://localhost:3000', 'http://127.0.0.1:3000']);

    await upsertAdmin(client, {
      id: CONTOSO_ADMIN_ID,
      email: CONTOSO_ADMIN_EMAIL,
      passwordHash: contosoPasswordHash,
    });
    await upsertMembership(client, CONTOSO_ID, CONTOSO_ADMIN_ID);

    await upsertSuperAdmin(client, {
      id: SUPER_ADMIN_ID,
      email: SUPER_ADMIN_EMAIL,
      passwordHash: await hashPassword(SEED_SUPER_ADMIN_PASSWORD),
    });

    const demoDocuments = await seedDemoKnowledge(client);

    await client.query('COMMIT');
    console.log(`Seeded business ${BUSINESS_ID} with widget key "${WIDGET_KEY}".`);
    console.log(`Seeded business ${CONTOSO_ID} with widget key "${CONTOSO_WIDGET_KEY}".`);
    console.log(`Business admins: ${DEMO_ADMIN_EMAIL}, ${CONTOSO_ADMIN_EMAIL} (password from SEED_ADMIN_PASSWORD).`);
    console.log(`Super admin: ${SUPER_ADMIN_EMAIL} (password from SEED_SUPER_ADMIN_PASSWORD).`);
    console.log(
      demoDocuments > 0
        ? `Queued ${demoDocuments} demo knowledge documents for embedding.`
        : 'Demo knowledge documents already present; nothing queued.'
    );
    if (process.env.NODE_ENV === 'production') {
      console.log('WARNING: change seeded passwords before exposing this deployment.');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

seed()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
