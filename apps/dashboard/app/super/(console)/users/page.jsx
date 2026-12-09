'use client';

import { useCallback, useEffect, useState } from 'react';
import PlatformShell from '@/components/PlatformShell';
import Modal from '@/components/Modal';
import { SkeletonRows } from '@/components/Loading';
import { useToast } from '@/components/ToastProvider';
import { apiRequest } from '@/lib/api';
import { DOC_STATUS_BADGE, formatNumber, relativeTime } from '@/lib/format';

function passwordProblem(password) {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

export default function UsersPage() {
  const toast = useToast();
  const [filters, setFilters] = useState({ q: '', role: '', page: 1 });
  const [searchInput, setSearchInput] = useState('');
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [businesses, setBusinesses] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    role: 'business_admin',
    businessId: '',
    name: '',
    email: '',
    password: '',
  });
  const [createError, setCreateError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetUser, setResetUser] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.q === searchInput ? current : { ...current, q: searchInput, page: 1 }
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(filters.page), pageSize: '20' });
    if (filters.q) params.set('q', filters.q);
    if (filters.role) params.set('role', filters.role);

    setLoading(true);
    try {
      const data = await apiRequest(`/api/platform/users?${params}`, { scope: 'platform' });
      setList(data);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiRequest('/api/platform/businesses?pageSize=50', { scope: 'platform' })
      .then((data) => setBusinesses(data.businesses))
      .catch(() => setBusinesses([]));
  }, []);

  async function createUser(event) {
    event?.preventDefault?.();
    setCreateError('');

    const problem = passwordProblem(createForm.password);
    if (problem) return setCreateError(problem);
    if (createForm.role === 'business_admin' && !createForm.businessId) {
      return setCreateError('Select a business for this business admin.');
    }

    setBusy(true);
    try {
      await apiRequest('/api/platform/users', {
        method: 'POST',
        scope: 'platform',
        body: {
          role: createForm.role,
          businessId: createForm.role === 'business_admin' ? createForm.businessId : null,
          name: createForm.name,
          email: createForm.email,
          password: createForm.password,
        },
      });
      toast('Account created.', 'info');
      setCreateOpen(false);
      setCreateForm({ role: 'business_admin', businessId: '', name: '', email: '', password: '' });
      await load();
    } catch (requestError) {
      setCreateError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(user) {
    const next = user.status === 'active' ? 'disabled' : 'active';
    setBusy(true);
    try {
      await apiRequest(`/api/platform/users/${user.id}/status`, {
        method: 'POST',
        scope: 'platform',
        body: { status: next },
      });
      toast(`User ${next === 'active' ? 'enabled' : 'disabled'}.`, 'info');
      await load();
    } catch (requestError) {
      toast(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(event) {
    event?.preventDefault?.();
    setResetError('');
    const problem = passwordProblem(resetPassword);
    if (problem) return setResetError(problem);

    setBusy(true);
    try {
      await apiRequest(`/api/platform/users/${resetUser.id}/password`, {
        method: 'POST',
        scope: 'platform',
        body: { password: resetPassword },
      });
      toast('Password reset. Share the new password securely.', 'info');
      setResetUser(null);
      setResetPassword('');
    } catch (requestError) {
      setResetError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const pagination = list?.pagination;

  return (
    <PlatformShell
      title="Users"
      subtitle="Business admins and super admin accounts."
      actions={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            Refresh
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setCreateOpen(true)}>
            Create account
          </button>
        </>
      }
    >
      {error ? <div className="error-text">{error}</div> : null}

      <div className="toolbar">
        <div className="search">
          <input
            className="input"
            type="search"
            placeholder="Search by email or name…"
            aria-label="Search users"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <select
          className="select"
          aria-label="Filter by role"
          value={filters.role}
          onChange={(event) =>
            setFilters((current) => ({ ...current, role: event.target.value, page: 1 }))
          }
        >
          <option value="">All roles</option>
          <option value="business_admin">Business admins</option>
          <option value="super_admin">Super admins</option>
        </select>
      </div>

      {loading && !list ? (
        <div className="card">
          <SkeletonRows rows={6} />
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Role</th>
                  <th>Business</th>
                  <th>Status</th>
                  <th>Last login</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {list?.users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="muted">
                      No users match this search.
                    </td>
                  </tr>
                ) : (
                  list?.users.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{user.email}</div>
                        <div className="small muted">{user.name || 'No name set'}</div>
                      </td>
                      <td>
                        <span
                          className={`badge badge-plain ${
                            user.platform_role === 'super_admin' ? 'badge-pink' : 'badge-ai'
                          }`}
                        >
                          {user.platform_role === 'super_admin' ? 'Super admin' : 'Business admin'}
                        </span>
                      </td>
                      <td className="small">
                        {user.business_name || <span className="muted">Platform</span>}
                        {user.business_status && user.business_status !== 'active' ? (
                          <div className="small muted">{user.business_status}</div>
                        ) : null}
                      </td>
                      <td>
                        <span className={`badge ${DOC_STATUS_BADGE[user.status] || ''}`}>
                          {user.status}
                        </span>
                      </td>
                      <td className="small muted nowrap">{relativeTime(user.last_login_at)}</td>
                      <td>
                        <div className="actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setResetUser(user);
                              setResetPassword('');
                              setResetError('');
                            }}
                          >
                            Reset password
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              user.status === 'active' ? 'btn-danger' : 'btn-secondary'
                            }`}
                            disabled={busy}
                            onClick={() => toggleStatus(user)}
                          >
                            {user.status === 'active' ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {pagination ? (
            <div className="pager" style={{ border: 0 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pagination.page <= 1}
                onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {pagination.totalPages} · {formatNumber(pagination.total)}{' '}
                users
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
              >
                Next
              </button>
            </div>
          ) : null}
        </>
      )}

      <Modal
        open={createOpen}
        title="Create account"
        subtitle="Public registration cannot create super admins; this form can."
        onClose={() => setCreateOpen(false)}
        actions={[
          { label: 'Cancel', onClick: () => setCreateOpen(false) },
          { label: busy ? 'Creating…' : 'Create', variant: 'btn', disabled: busy, onClick: createUser },
        ]}
      >
        <form onSubmit={createUser}>
          <div className="error-text">{createError}</div>

          <div className="field">
            <label htmlFor="role">Role</label>
            <select
              className="select"
              id="role"
              value={createForm.role}
              onChange={(event) =>
                setCreateForm({ ...createForm, role: event.target.value, businessId: '' })
              }
            >
              <option value="business_admin">Business admin</option>
              <option value="super_admin">Super admin</option>
            </select>
          </div>

          {createForm.role === 'business_admin' ? (
            <div className="field">
              <label htmlFor="business">Business</label>
              <select
                className="select"
                id="business"
                value={createForm.businessId}
                onChange={(event) => setCreateForm({ ...createForm, businessId: event.target.value })}
              >
                <option value="">Select a business…</option>
                {businesses.map((business) => (
                  <option key={business.id} value={business.id}>
                    {business.name} ({business.status})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="new-name">Name</label>
              <input
                className="input"
                id="new-name"
                value={createForm.name}
                onChange={(event) => setCreateForm({ ...createForm, name: event.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="new-email">Email</label>
              <input
                className="input"
                id="new-email"
                type="email"
                required
                value={createForm.email}
                onChange={(event) => setCreateForm({ ...createForm, email: event.target.value })}
              />
            </div>
            <div className="field span-2">
              <label htmlFor="new-password">Initial password</label>
              <input
                className="input"
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                value={createForm.password}
                onChange={(event) => setCreateForm({ ...createForm, password: event.target.value })}
              />
              <span className="hint">At least 8 characters, with a letter and a number.</span>
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resetUser)}
        title="Reset password"
        subtitle={resetUser?.email}
        onClose={() => setResetUser(null)}
        actions={[
          { label: 'Cancel', onClick: () => setResetUser(null) },
          {
            label: busy ? 'Resetting…' : 'Reset password',
            variant: 'btn',
            disabled: busy,
            onClick: submitReset,
          },
        ]}
      >
        <form onSubmit={submitReset}>
          <div className="error-text">{resetError}</div>
          <div className="field">
            <label htmlFor="reset-password">New password</label>
            <input
              className="input"
              id="reset-password"
              type="password"
              autoComplete="new-password"
              value={resetPassword}
              onChange={(event) => setResetPassword(event.target.value)}
            />
            <span className="hint">
              Existing sessions stay valid until they expire; the new password is required at the
              next sign-in.
            </span>
          </div>
        </form>
      </Modal>
    </PlatformShell>
  );
}
