import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const BUSINESS_ID = '00000000-0000-4000-8000-000000000001';
const WIDGET_KEY = 'demo-widget-key';

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO businesses (id, name, status)
       VALUES ($1, $2, 'active')
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = 'active'`,
      [BUSINESS_ID, 'AskNovaX Demo Store']
    );

    await client.query(
      `INSERT INTO widget_configs (business_id, widget_key, greeting, appearance)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (business_id) DO UPDATE
       SET widget_key = EXCLUDED.widget_key,
           greeting = EXCLUDED.greeting,
           appearance = EXCLUDED.appearance`,
      [
        BUSINESS_ID,
        WIDGET_KEY,
        'Hi! Ask me anything about the demo store.',
        JSON.stringify({ primaryColor: '#4f46e5' }),
      ]
    );

    for (const domain of ['http://localhost:3000', 'http://127.0.0.1:3000']) {
      await client.query(
        `INSERT INTO allowed_domains (business_id, domain)
         VALUES ($1, $2)
         ON CONFLICT (business_id, domain) DO NOTHING`,
        [BUSINESS_ID, domain]
      );
    }

    await client.query('COMMIT');
    console.log(`Seeded business ${BUSINESS_ID} with widget key "${WIDGET_KEY}".`);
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
