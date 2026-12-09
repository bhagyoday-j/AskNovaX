/**
 * Browser-based smoke test for the Next.js dashboards and the embedded widget.
 *
 * Prerequisites (all running):
 *   API      http://127.0.0.1:3000   (npm start)
 *   Next app http://127.0.0.1:3001   (npm run start --workspace apps/dashboard)
 *
 * Usage: node scripts/browser-check.mjs
 * Env: CHROME_PATH, WEB_BASE_URL, API_BASE_URL
 */
import { chromium } from 'playwright-core';

const WEB = (process.env.WEB_BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const API = (process.env.API_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const CHROME =
  process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ORIGIN = 'http://localhost:3000';
const DEMO_KEY = process.env.VERIFY_WIDGET_KEY || 'demo-widget-key';

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(path, { method = 'GET', body, origin } = {}) {
  const headers = { Accept: 'application/json' };
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, ok: response.ok, data };
}

function parseSse(text) {
  return text
    .split(/\r?\n\r?\n/)
    .map((frame) => {
      const lines = frame.split(/\r?\n/);
      let event = 'message';
      const data = [];
      lines.forEach((line) => {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
      });
      if (!data.length) return null;
      try {
        return { event, data: JSON.parse(data.join('\n')) };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function widgetMessage(payload) {
  const response = await fetch(`${API}/api/widget/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Origin: ORIGIN },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  return { status: response.status, events: parseSse(text), data: text };
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  try {
    /* --------------------------- Business login --------------------------- */
    await page.goto(`${WEB}/login`, { waitUntil: 'networkidle' });
    check('Business login page renders', await page.locator('#email').isVisible());

    await page.fill('#email', 'admin@demo.test');
    await page.fill('#password', 'demo1234');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/overview');
    await page.locator('.stat .value').first().waitFor({ timeout: 20000 });

    check('Business admin lands on the dashboard', page.url().endsWith('/overview'));
    check(
      'Overview shows the seeded business name',
      (await page.locator('.brand-sub').innerText()).includes('AskNovaX Demo Store')
    );
    check(
      'Overview renders real statistics cards',
      (await page.locator('.stat').count()) >= 7,
      String(await page.locator('.stat').count())
    );
    check(
      'Overview shows recent conversations',
      (await page.locator('table.table tbody tr').count()) >= 1
    );

    /* --------------------------- Navigation ------------------------------- */
    await page.locator('.nav a[href="/conversations"]').click();
    await page.waitForURL('**/conversations');
    await page.locator('.conv-item').first().waitFor({ timeout: 15000 });
    check('Conversation inbox loads', (await page.locator('.conv-item').count()) >= 1);

    check(
      'Conversation filters are available',
      (await page.locator('select[aria-label="Filter by status"]').count()) === 1 &&
        (await page.locator('select[aria-label="Filter by handling mode"]').count()) === 1
    );

    /* ------------------- Handover via the dashboard UI -------------------- */
    const visitorId = `uicheck_${Date.now()}`;
    const handover = await api('/api/widget/handover', {
      method: 'POST',
      origin: ORIGIN,
      body: { widgetKey: DEMO_KEY, visitorId },
    });
    const conversationId = handover.data?.conversationId;
    check('API created a handover request for the UI test', Boolean(conversationId), JSON.stringify(handover.data));

    const suffix = visitorId.slice(-6);
    await page.locator('input[aria-label="Search conversations"]').fill(suffix);
    await page.waitForTimeout(900);
    await page.locator('.conv-item').first().waitFor({ timeout: 15000 });
    await page.locator('.conv-item').first().click();
    await page.locator('.detail-head').waitFor({ timeout: 15000 });

    check(
      'Admin sees the human handover request',
      (await page.locator('.detail-head').innerText()).includes('Human requested')
    );

    const accept = page.getByRole('button', { name: /accept handover/i });
    check('Accept handover button is available', await accept.isVisible());
    await accept.click();
    await page.waitForFunction(
      () => document.querySelector('.detail-head')?.innerText.includes('Human active'),
      { timeout: 15000 }
    );
    check('Admin takeover updates the conversation status', true);

    const humanReply = `Dashboard reply ${Date.now()}`;
    await page.fill('textarea[aria-label="Message to the customer"]', humanReply);
    await page.click('button:has-text("Send reply")');
    await page.getByText(humanReply).first().waitFor({ timeout: 15000 });
    check('Human reply is sent from the dashboard and shown in the transcript', true);

    let historyAfterReply = null;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      historyAfterReply = await api(
        `/api/widget/history?key=${encodeURIComponent(DEMO_KEY)}&conversationId=${conversationId}&visitorId=${visitorId}`,
        { origin: ORIGIN }
      );
      if (historyAfterReply.data?.messages?.some((message) => message.content === humanReply)) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    check(
      'Customer receives the human reply in the widget history',
      historyAfterReply?.data?.messages?.some((message) => message.content === humanReply),
      JSON.stringify({ status: historyAfterReply?.status, messages: historyAfterReply?.data?.messages?.map((m) => m.content) || null })
    );

    const customerText = `Customer follow-up ${Date.now()}`;
    await widgetMessage({
      widgetKey: DEMO_KEY,
      conversationId,
      visitorId,
      message: customerText,
      clientMessageId: `ui-${Date.now()}`,
    });
    await page.getByText(customerText).first().waitFor({ timeout: 15000 });
    check('Dashboard receives a new customer message in real time', true);

    const returnButton = page.getByRole('button', { name: /return to ai/i });
    check('Return to AI button is available', await returnButton.isVisible());
    await returnButton.click();
    await page.waitForFunction(
      () => document.querySelector('.detail-head')?.innerText.includes('AI active'),
      { timeout: 15000 }
    );
    check('Returning control to AI restores AI mode', true);

    /* ---------------------------- Knowledge ------------------------------- */
    await page.locator('.nav a[href="/knowledge"]').click();
    await page.waitForURL('**/knowledge');
    await page.locator('#faq-question').waitFor({ timeout: 15000 });
    check('Knowledge page renders the FAQ form', await page.locator('#faq-answer').isVisible());
    check('Knowledge ingest tabs exist', (await page.locator('.tabs button').count()) === 3);

    await page.locator('.tabs button', { hasText: 'PDF' }).click();
    check('PDF upload form is available', await page.locator('#pdf-file').isVisible());

    await page.locator('.tabs button', { hasText: 'FAQ' }).click();
    const uniqueQuestion = `Browser check question ${Date.now()}?`;
    await page.fill('#faq-question', uniqueQuestion);
    await page.fill('#faq-answer', 'Browser check answer that is long enough to be indexed.');
    await page.click('button:has-text("Add FAQ")');
    await page.getByText(uniqueQuestion).first().waitFor({ timeout: 20000 });
    check('Admin can add a FAQ from the dashboard', true);

    /* ----------------------------- Settings ------------------------------- */
    await page.locator('.nav a[href="/settings"]').click();
    await page.waitForURL('**/settings');
    await page.locator('#displayName').waitFor({ timeout: 15000 });
    check('Settings page exposes widget branding fields', await page.locator('#greeting').isVisible());
    check(
      'Settings shows the install snippet',
      (await page.locator('.code-block', { hasText: 'loader.js' }).count()) >= 1
    );
    check(
      'Settings lists allowed domains',
      (await page.locator('.chip-domain').count()) >= 1
    );

    const brandingName = `Browser Check ${Date.now()}`;
    await page.fill('#displayName', brandingName);
    await page.click('button:has-text("Save settings")');
    await page.getByText(/Widget settings saved/i).first().waitFor({ timeout: 15000 });
    const publicConfig = await api(`/api/widget/config?key=${encodeURIComponent(DEMO_KEY)}`, {
      origin: ORIGIN,
    });
    check(
      'Saved settings are applied to the public widget config',
      publicConfig.data?.displayName === brandingName
    );

    /* ----------------------------- Analytics ------------------------------ */
    await page.locator('.nav a[href="/analytics"]').click();
    await page.waitForURL('**/analytics');
    await page.locator('.stat .value').first().waitFor({ timeout: 15000 });
    check('Analytics page renders usage statistics', (await page.locator('.stat').count()) >= 8);
    check(
      'Analytics includes the daily usage table',
      (await page.locator('table.table tbody tr').count()) >= 1
    );

    /* --------------------------- Widget on demo ---------------------------- */
    const demoPage = await context.newPage();
    const widgetErrors = [];
    demoPage.on('pageerror', (error) => widgetErrors.push(error.message));
    await demoPage.goto(`${API}/demo/`, { waitUntil: 'networkidle' });
    await demoPage.waitForFunction(
      () => {
        const host = document.querySelector('#asknovax-widget-host');
        const title = host?.shadowRoot?.getElementById('title');
        return Boolean(title && title.textContent.trim().length > 0);
      },
      { timeout: 20000 }
    );

    const widgetState = await demoPage.evaluate(() => {
      const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
      shadow.getElementById('launcher').click();
      return {
        title: shadow.getElementById('title').textContent,
        greeting: shadow.getElementById('messages').textContent,
        handoverVisible: !shadow.getElementById('handover').hidden,
        panelOpen: !shadow.getElementById('panel').hidden,
      };
    });
    check('Widget mounts in Shadow DOM on a normal website', widgetState.panelOpen);
    check('Widget shows the business display name', widgetState.title.includes('Browser Check'));
    check('Widget shows the greeting message', widgetState.greeting.length > 0);
    check('Widget exposes the human handover action', widgetState.handoverVisible);

    await demoPage.evaluate(() => {
      const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
      const input = shadow.getElementById('input');
      input.value = 'What is the warranty on your products?';
      shadow.getElementById('form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
    });

    await demoPage.waitForFunction(
      () => {
        const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
        return shadow.querySelectorAll('.msg.visitor').length >= 1;
      },
      { timeout: 20000 }
    );
    check('Widget sends a customer message', true);

    await demoPage.waitForFunction(
      () => {
        const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
        const banner = shadow.getElementById('banner');
        const error = shadow.querySelector('.msg.error');
        const assistant = shadow.querySelector('.msg.assistant, .msg.human');
        return (banner && !banner.hidden) || Boolean(error) || Boolean(assistant);
      },
      { timeout: 90000 }
    );

    // If the AI answered normally, request a human explicitly to verify the
    // customer-facing handover state.
    const widgetStateBeforeHandover = await demoPage.evaluate(() => {
      const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
      return {
        bannerVisible: !shadow.getElementById('banner').hidden,
        handoverVisible: !shadow.getElementById('handover').hidden,
      };
    });

    if (!widgetStateBeforeHandover.bannerVisible && widgetStateBeforeHandover.handoverVisible) {
      await demoPage.evaluate(() => {
        document.querySelector('#asknovax-widget-host').shadowRoot.getElementById('handover').click();
      });
    }

    await demoPage.waitForFunction(
      () => {
        const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
        const banner = shadow.getElementById('banner');
        return banner && !banner.hidden && shadow.getElementById('banner-text').textContent.length > 0;
      },
      { timeout: 30000 }
    );

    const widgetAfterAnswer = await demoPage.evaluate(() => {
      const shadow = document.querySelector('#asknovax-widget-host').shadowRoot;
      return {
        status: shadow.getElementById('status').textContent,
        banner: shadow.getElementById('banner-text').textContent,
        hasError: Boolean(shadow.querySelector('.msg.error')),
        messages: shadow.getElementById('messages').textContent,
      };
    });
    check(
      'Widget shows the waiting-for-agent state',
      widgetAfterAnswer.banner.length > 0,
      widgetAfterAnswer.messages.slice(0, 200)
    );
    check('Widget has no uncaught page errors', widgetErrors.length === 0, widgetErrors.join('; '));

    /* ----------------------------- Super admin ----------------------------- */
    await page.goto(`${WEB}/super/login`, { waitUntil: 'networkidle' });
    await page.fill('#email', 'super@asknovax.test');
    await page.fill('#password', 'demo1234');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/super/overview');
    await page.locator('.stat .value').first().waitFor({ timeout: 20000 });
    check('Super admin signs in to the platform console', page.url().endsWith('/super/overview'));
    check(
      'Platform overview shows business and usage statistics',
      (await page.locator('.stat').count()) >= 8
    );
    check(
      'Platform overview lists recent businesses',
      (await page.locator('table.table tbody tr').count()) >= 1
    );

    await page.locator('.nav a[href="/super/businesses"]').click();
    await page.waitForURL('**/super/businesses');
    await page.locator('table.table tbody tr').first().waitFor({ timeout: 15000 });
    check('Business management table loads', (await page.locator('table.table tbody tr').count()) >= 2);

    await page.locator('button:has-text("Details")').first().click();
    await page.locator('.modal').waitFor({ timeout: 15000 });
    await page.locator('.modal .mono').first().waitFor({ timeout: 15000 });
    const detailText = await page.locator('.modal').innerText();
    check(
      'Business detail modal opens with widget info',
      detailText.includes('Widget key') && detailText.includes('Allowed domains')
    );
    check('Business detail modal lists workspace users', detailText.includes('@'));
    await page.keyboard.press('Escape');
    await page.locator('.modal').waitFor({ state: 'detached', timeout: 10000 });

    await page.locator('.nav a[href="/super/users"]').click();
    await page.waitForURL('**/super/users');
    await page.locator('table.table tbody tr').first().waitFor({ timeout: 15000 });
    check('User management table loads', (await page.locator('table.table tbody tr').count()) >= 2);

    await page.locator('.nav a[href="/super/health"]').click();
    await page.waitForURL('**/super/health');
    await page.locator('.stat .value').first().waitFor({ timeout: 20000 });
    const healthText = await page.locator('.content').innerText();
    check(
      'System health page reports database and LLM status',
      /database/i.test(healthText) && /llm/i.test(healthText),
      healthText.slice(0, 200)
    );

    await page.locator('.nav a[href="/super/activity"]').click();
    await page.waitForURL('**/super/activity');
    await page.locator('table.table tbody tr').first().waitFor({ timeout: 15000 });
    check('Audit log page loads', (await page.locator('table.table tbody tr').count()) >= 1);

    check('Dashboard pages produced no uncaught errors', pageErrors.length === 0, pageErrors.join('; '));
  } finally {
    await browser.close();
  }

  console.log(`\n${passed} browser checks passed, ${failures.length} failed.`);
  if (failures.length) {
    console.error('\nFailures:');
    failures.forEach((failure) => console.error(` - ${failure}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\nBrowser check crashed:', error);
  process.exitCode = 1;
});
