import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
});

pool.on('error', (error) => {
  console.error('[db] idle client error:', error.message);
});

export const query = (text, params) => pool.query(text, params);
