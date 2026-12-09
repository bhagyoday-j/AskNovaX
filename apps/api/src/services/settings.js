import { query, withTransaction } from '../db.js';
import { badRequest, notFound } from '../utils/httpError.js';
import { normalizeDomainInput } from '../utils/origin.js';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const LAUNCHER_POSITIONS = ['bottom-right', 'bottom-left'];
const MAX_DOMAINS = 20;

export function primaryColorOf(appearance) {
  const value = appearance && typeof appearance === 'object' ? appearance.primaryColor : null;
  return typeof value === 'string' && HEX_COLOR.test(value) ? value : '#6a5fc1';
}

export async function getWidgetSettings(businessId) {
  const [config, domains] = await Promise.all([
    query(
      `SELECT wc.widget_key, wc.greeting, wc.appearance, wc.handover_enabled,
              wc.display_name, wc.launcher_position, b.name AS business_name
         FROM widget_configs wc
         JOIN businesses b ON b.id = wc.business_id
        WHERE wc.business_id = $1`,
      [businessId]
    ),
    query(
      `SELECT id, domain, created_at FROM allowed_domains
        WHERE business_id = $1
        ORDER BY created_at`,
      [businessId]
    ),
  ]);

  const row = config.rows[0];
  if (!row) throw notFound('Widget settings not found.');

  return {
    widgetKey: row.widget_key,
    businessName: row.business_name,
    displayName: row.display_name || row.business_name,
    greeting: row.greeting,
    primaryColor: primaryColorOf(row.appearance),
    launcherPosition: row.launcher_position,
    handoverEnabled: row.handover_enabled,
    allowedDomains: domains.rows.map((domain) => ({
      id: domain.id,
      domain: domain.domain,
      createdAt: domain.created_at,
    })),
  };
}

export function normalizeDomains(input) {
  if (!Array.isArray(input)) throw badRequest('allowedDomains must be an array.');
  if (input.length > MAX_DOMAINS) {
    throw badRequest(`At most ${MAX_DOMAINS} allowed domains are supported.`);
  }

  const seen = new Set();
  const output = [];
  for (const entry of input) {
    const normalized = normalizeDomainInput(entry);
    if (!normalized) {
      throw badRequest(`"${String(entry).slice(0, 80)}" is not a valid domain or origin.`);
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      output.push(normalized);
    }
  }
  return output;
}

export async function updateWidgetSettings(businessId, input) {
  const current = await getWidgetSettings(businessId);
  const updates = {};

  if (input.displayName !== undefined) {
    const value = String(input.displayName || '').trim();
    if (!value) throw badRequest('Display name is required.');
    if (value.length > 80) throw badRequest('Display name must be 80 characters or fewer.');
    updates.displayName = value;
  }

  if (input.greeting !== undefined) {
    const value = String(input.greeting || '').trim();
    if (!value) throw badRequest('Greeting message is required.');
    if (value.length > 500) throw badRequest('Greeting message must be 500 characters or fewer.');
    updates.greeting = value;
  }

  if (input.primaryColor !== undefined) {
    const value = String(input.primaryColor || '').trim();
    if (!HEX_COLOR.test(value)) throw badRequest('Primary color must be a hex value like #6a5fc1.');
    updates.primaryColor = value.toLowerCase();
  }

  if (input.launcherPosition !== undefined) {
    if (!LAUNCHER_POSITIONS.includes(input.launcherPosition)) {
      throw badRequest('Launcher position must be bottom-right or bottom-left.');
    }
    updates.launcherPosition = input.launcherPosition;
  }

  if (input.handoverEnabled !== undefined) {
    updates.handoverEnabled = Boolean(input.handoverEnabled);
  }

  const domains =
    input.allowedDomains !== undefined ? normalizeDomains(input.allowedDomains) : null;

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE widget_configs
          SET display_name = COALESCE($2, display_name),
              greeting = COALESCE($3, greeting),
              appearance = jsonb_set(
                COALESCE(appearance, '{}'::jsonb),
                '{primaryColor}',
                to_jsonb(COALESCE($4, $7)::text)
              ),
              launcher_position = COALESCE($5, launcher_position),
              handover_enabled = COALESCE($6, handover_enabled),
              updated_at = now()
        WHERE business_id = $1`,
      [
        businessId,
        updates.displayName ?? null,
        updates.greeting ?? null,
        updates.primaryColor ?? null,
        updates.launcherPosition ?? null,
        updates.handoverEnabled ?? null,
        current.primaryColor,
      ]
    );

    if (domains) {
      await client.query('DELETE FROM allowed_domains WHERE business_id = $1', [businessId]);
      for (const domain of domains) {
        await client.query(
          `INSERT INTO allowed_domains (business_id, domain)
           VALUES ($1, $2)
           ON CONFLICT (business_id, domain) DO NOTHING`,
          [businessId, domain]
        );
      }
    }
  });

  return getWidgetSettings(businessId);
}

export async function addAllowedDomain(businessId, rawDomain) {
  const domain = normalizeDomainInput(rawDomain);
  if (!domain) throw badRequest('Enter a valid domain or origin, for example https://example.com.');

  const count = await query(
    'SELECT count(*)::int AS count FROM allowed_domains WHERE business_id = $1',
    [businessId]
  );
  if (count.rows[0].count >= MAX_DOMAINS) {
    throw badRequest(`At most ${MAX_DOMAINS} allowed domains are supported.`);
  }

  const { rows } = await query(
    `INSERT INTO allowed_domains (business_id, domain)
     VALUES ($1, $2)
     ON CONFLICT (business_id, domain) DO UPDATE SET domain = EXCLUDED.domain
     RETURNING id, domain, created_at`,
    [businessId, domain]
  );
  return rows[0];
}

export async function removeAllowedDomain(businessId, domainId) {
  const { rowCount } = await query(
    'DELETE FROM allowed_domains WHERE id = $1 AND business_id = $2',
    [domainId, businessId]
  );
  return rowCount > 0;
}

export function launcherPositions() {
  return LAUNCHER_POSITIONS;
}
