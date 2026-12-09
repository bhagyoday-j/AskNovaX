'use client';

import { useEffect, useState } from 'react';
import BusinessShell from '@/components/BusinessShell';
import { SkeletonRows } from '@/components/Loading';
import { useToast } from '@/components/ToastProvider';
import { apiRequest } from '@/lib/api';
import { demoUrl } from '@/lib/links';

export default function SettingsPage() {
  const toast = useToast();
  const [settings, setSettings] = useState(null);
  const [installSnippet, setInstallSnippet] = useState('');
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [domainBusy, setDomainBusy] = useState(false);
  const [form, setForm] = useState({
    displayName: '',
    greeting: '',
    primaryColor: '#6a5fc1',
    launcherPosition: 'bottom-right',
    handoverEnabled: true,
  });

  function applySettings(data) {
    setSettings(data.settings);
    setInstallSnippet(data.installSnippet);
    setForm({
      displayName: data.settings.displayName,
      greeting: data.settings.greeting,
      primaryColor: data.settings.primaryColor,
      launcherPosition: data.settings.launcherPosition,
      handoverEnabled: data.settings.handoverEnabled,
    });
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiRequest('/api/admin/settings'), apiRequest('/api/admin/me')])
      .then(([settingsData, profile]) => {
        if (cancelled) return;
        applySettings(settingsData);
        setMe(profile);
        setError('');
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Could not load widget settings.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copied to the clipboard.`, 'info');
    } catch {
      toast('Your browser blocked clipboard access. Select and copy manually.', 'error');
    }
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const data = await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: {
          displayName: form.displayName,
          greeting: form.greeting,
          primaryColor: form.primaryColor,
          launcherPosition: form.launcherPosition,
          handoverEnabled: form.handoverEnabled,
        },
      });
      applySettings(data);
      toast('Widget settings saved. They apply to the embedded widget immediately.', 'info');
    } catch (requestError) {
      toast(requestError.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function addDomain(event) {
    event.preventDefault();
    const value = domainInput.trim();
    if (!value) return;

    setDomainBusy(true);
    try {
      const data = await apiRequest('/api/admin/settings/domains', {
        method: 'POST',
        body: { domain: value },
      });
      setSettings(data.settings);
      setDomainInput('');
      toast('Domain allowed for the widget.', 'info');
    } catch (requestError) {
      toast(requestError.message, 'error');
    } finally {
      setDomainBusy(false);
    }
  }

  async function removeDomain(domain) {
    setDomainBusy(true);
    try {
      await apiRequest(`/api/admin/settings/domains/${domain.id}`, { method: 'DELETE' });
      setSettings((current) => ({
        ...current,
        allowedDomains: current.allowedDomains.filter((item) => item.id !== domain.id),
      }));
      toast('Domain removed.', 'info');
    } catch (requestError) {
      toast(requestError.message, 'error');
    } finally {
      setDomainBusy(false);
    }
  }

  return (
    <BusinessShell title="Widget settings" subtitle="Branding, behavior and the domains allowed to embed your widget.">
      {error ? <div className="error-text">{error}</div> : null}

      {!settings ? (
        <div className="card">
          <SkeletonRows rows={6} />
        </div>
      ) : (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div className="stack">
            <form className="card" onSubmit={save}>
              <div className="card-head">
                <div>
                  <h2>Appearance &amp; behavior</h2>
                  <p>Stored in the database and served by the public widget config API.</p>
                </div>
              </div>

              <div className="field">
                <label htmlFor="displayName">Widget display name</label>
                <input
                  className="input"
                  id="displayName"
                  maxLength={80}
                  value={form.displayName}
                  onChange={(event) => setForm({ ...form, displayName: event.target.value })}
                />
              </div>

              <div className="field">
                <label htmlFor="greeting">Welcome message</label>
                <textarea
                  className="textarea"
                  id="greeting"
                  maxLength={500}
                  value={form.greeting}
                  onChange={(event) => setForm({ ...form, greeting: event.target.value })}
                />
                <span className="hint">{form.greeting.length}/500 characters</span>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label htmlFor="primaryColor">Primary color</label>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <input
                      type="color"
                      id="primaryColor"
                      value={form.primaryColor}
                      onChange={(event) => setForm({ ...form, primaryColor: event.target.value })}
                      style={{
                        width: 46,
                        height: 42,
                        padding: 2,
                        border: '1px solid var(--line-cool)',
                        borderRadius: 6,
                        background: '#fff',
                      }}
                    />
                    <input
                      className="input mono"
                      aria-label="Primary color hex value"
                      value={form.primaryColor}
                      maxLength={7}
                      onChange={(event) => setForm({ ...form, primaryColor: event.target.value })}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="launcherPosition">Launcher position</label>
                  <select
                    className="select"
                    id="launcherPosition"
                    value={form.launcherPosition}
                    onChange={(event) => setForm({ ...form, launcherPosition: event.target.value })}
                  >
                    <option value="bottom-right">Bottom right</option>
                    <option value="bottom-left">Bottom left</option>
                  </select>
                </div>
              </div>

              <div className="field">
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={form.handoverEnabled}
                    onChange={(event) =>
                      setForm({ ...form, handoverEnabled: event.target.checked })
                    }
                  />
                  <span>
                    Enable human handover
                    <span className="hint" style={{ display: 'block' }}>
                      Shows “Talk to a human” and routes unanswered questions to your team.
                    </span>
                  </span>
                </label>
              </div>

              <button className="btn" type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save settings'}
              </button>
            </form>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Allowed domains</h2>
                  <p>
                    Server-side origin validation. Requests from other origins are rejected with
                    403, even with a valid widget key.
                  </p>
                </div>
              </div>

              {settings.allowedDomains.length === 0 ? (
                <div className="banner-inline">
                  <span aria-hidden="true">!</span>
                  <span>
                    No domains yet — the widget will reject browser requests. Add the site where you
                    embed it, for example <span className="inline-code">https://example.com</span>.
                  </span>
                </div>
              ) : (
                <div className="inline-list" style={{ marginBottom: 14 }}>
                  {settings.allowedDomains.map((domain) => (
                    <span key={domain.id} className="chip-domain">
                      {domain.domain}
                      <button
                        type="button"
                        aria-label={`Remove ${domain.domain}`}
                        title={`Remove ${domain.domain}`}
                        disabled={domainBusy}
                        onClick={() => removeDomain(domain)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <form className="row" onSubmit={addDomain} style={{ alignItems: 'stretch' }}>
                <input
                  className="input"
                  aria-label="Domain or origin to allow"
                  placeholder="https://example.com or *.example.com"
                  value={domainInput}
                  onChange={(event) => setDomainInput(event.target.value)}
                />
                <button className="btn btn-secondary" type="submit" disabled={domainBusy}>
                  Add domain
                </button>
              </form>
              <p className="help" style={{ marginTop: 10 }}>
                Wildcards such as <span className="inline-code">https://*.example.com</span> match
                subdomains and the apex domain. Ports are part of the origin
                (<span className="inline-code">http://localhost:3000</span>).
              </p>
            </div>
          </div>

          <div className="stack">
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Install your widget</h2>
                  <p>Paste this snippet before the closing body tag of the allowed website.</p>
                </div>
              </div>

              <div className="small muted">Widget key</div>
              <div className="copy-row">
                <div className="code-block">{settings.widgetKey}</div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => copy(settings.widgetKey, 'Widget key')}
                >
                  Copy
                </button>
              </div>

              <div className="small muted" style={{ margin: '16px 0 0' }}>
                Install snippet
              </div>
              <div className="copy-row">
                <div className="code-block">{installSnippet}</div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => copy(installSnippet, 'Install snippet')}
                >
                  Copy
                </button>
              </div>

              <div className="row" style={{ marginTop: 14 }}>
                <a className="btn btn-secondary btn-sm" href={demoUrl} target="_blank" rel="noopener noreferrer">
                  Test in the demo site ↗
                </a>
                <span className="help">
                  The demo site uses the seeded <span className="inline-code">demo-widget-key</span>,
                  not this workspace.
                </span>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Workspace</h2>
                  <p>Account and tenant details.</p>
                </div>
              </div>
              <div className="stack small">
                <div className="row-between">
                  <span className="muted">Business</span>
                  <span>{me?.business?.name || settings.businessName}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Your email</span>
                  <span>{me?.user?.email}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Documents</span>
                  <span>{me?.counts?.documents ?? 0}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Allowed domains</span>
                  <span>{settings.allowedDomains.length}</span>
                </div>
              </div>
              <div className="divider" />
              <p className="help" style={{ margin: 0 }}>
                Widget visitors never receive admin credentials, provider keys or business data they
                are not allowed to see. Only the public widget key and branding settings are exposed.
              </p>
            </div>
          </div>
        </div>
      )}
    </BusinessShell>
  );
}
