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

    await client.query('COMMIT');
    console.log(`Seeded business ${BUSINESS_ID} with widget key "${WIDGET_KEY}".`);
    console.log(`Seeded business ${CONTOSO_ID} with widget key "${CONTOSO_WIDGET_KEY}".`);
    console.log(`Business admins: ${DEMO_ADMIN_EMAIL}, ${CONTOSO_ADMIN_EMAIL} (password from SEED_ADMIN_PASSWORD).`);
    console.log(`Super admin: ${SUPER_ADMIN_EMAIL} (password from SEED_SUPER_ADMIN_PASSWORD).`);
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
