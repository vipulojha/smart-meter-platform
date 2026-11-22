import { useEffect, useMemo, useState } from 'react';
import { getApiErrorMessage } from '../services/apiClient';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import DataTable from '../components/ui/DataTable';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import EmptyState from '../components/ui/EmptyState';
import Modal from '../components/ui/Modal';
import { useConfirmDialog } from '../hooks/useConfirmDialog';
import PasswordField from '../components/auth/PasswordField';
import { createUser, fetchUsers, resetUserPassword, updateUser } from '../services/userService';
import { getStoredAuthUser } from '../services/authService';

const roleOptions = ['ADMIN', 'MANAGER', 'ANALYST', 'VIEWER'];
const statusOptions = ['ACTIVE', 'DISABLED'];

const initialForm = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  role: 'VIEWER',
  status: 'ACTIVE',
};

function formatDate(value) {
  if (!value) {
    return '—';
  }

  return new Date(value).toLocaleString();
}

function roleVariant(role) {
  if (role === 'ADMIN') return 'error';
  if (role === 'MANAGER') return 'warning';
  if (role === 'ANALYST') return 'info';
  return 'neutral';
}

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : 'neutral';
}

export default function UsersPage() {
  const currentAdmin = getStoredAuthUser();
  const { confirm, dialog } = useConfirmDialog();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [editingUser, setEditingUser] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [resettingUser, setResettingUser] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadUsers() {
      setLoading(true);
      setErrorMessage('');

      try {
        const rows = await fetchUsers();
        if (active) {
          setUsers(rows);
        }
      } catch (error) {
        if (active) {
          const message =
            error?.response?.status === 403
              ? 'Only administrators can manage users.'
              : getApiErrorMessage(error, 'Unable to load users.');
          setErrorMessage(message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadUsers();

    return () => {
      active = false;
    };
  }, []);

  const activeUserCount = useMemo(
    () => users.filter((user) => user.status === 'ACTIVE').length,
    [users],
  );

  const filteredUsers = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();
    return users.filter((user) => {
      const matchesSearch = !search || user.name.toLowerCase().includes(search) || user.email.toLowerCase().includes(search);
      const matchesRole = !roleFilter || user.role === roleFilter;
      const matchesStatus = !statusFilter || user.status === statusFilter;
      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, searchTerm, roleFilter, statusFilter]);

  function updateForm(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrorMessage('');
    setSuccessMessage('');
  }

  function beginEdit(user) {
    setEditingId(user.id);
    setEditingUser({
      name: user.name,
      role: user.role,
      status: user.status,
    });
    setErrorMessage('');
    setSuccessMessage('');
  }

  function cancelEdit() {
    setEditingId('');
    setEditingUser(null);
  }

  async function handleCreate(event) {
    event.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!form.name.trim()) {
      setErrorMessage('Name is required.');
      return;
    }

    if (!form.email.trim()) {
      setErrorMessage('Email is required.');
      return;
    }

    if (form.password.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return;
    }

    if (form.password !== form.confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSaving(true);

    try {
      const { confirmPassword: _, ...payload } = form;
      const user = await createUser(payload);
      setUsers((current) => [user, ...current]);
      setForm(initialForm);
      setCreateOpen(false);
      setSuccessMessage(`User account for ${user.name} created successfully.`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to create user.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(userId) {
    if (!editingUser) {
      return;
    }

    const currentUser = users.find((user) => user.id === userId);
    if (currentUser?.status === 'ACTIVE' && editingUser.status === 'DISABLED') {
      const confirmed = await confirm({
        title: 'Disable user access?',
        description: `${currentUser.name} will be immediately prevented from signing in.`,
        confirmLabel: 'Disable access',
        destructive: true,
      });
      if (!confirmed) {
        return;
      }
    }

    setSaving(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const user = await updateUser(userId, editingUser);
      setUsers((current) => current.map((row) => (row.id === user.id ? user : row)));
      setSuccessMessage(`User ${user.name} updated successfully.`);
      cancelEdit();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to update user.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(targetUser) {
    if (targetUser.id === currentAdmin?.id) {
      setErrorMessage('Administrators cannot disable their own account.');
      return;
    }

    const newStatus = targetUser.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    const disabling = newStatus === 'DISABLED';

    const confirmed = await confirm({
      title: disabling ? 'Disable platform access?' : 'Enable platform access?',
      description: disabling
        ? `${targetUser.name} will be immediately locked out and unable to sign in.`
        : `${targetUser.name} will be able to sign in again.`,
      confirmLabel: disabling ? 'Disable access' : 'Enable access',
      destructive: disabling,
    });
    if (!confirmed) {
      return;
    }

    setSaving(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const user = await updateUser(targetUser.id, { status: newStatus });
      setUsers((current) => current.map((row) => (row.id === user.id ? user : row)));
      setSuccessMessage(`User ${user.name} is now ${newStatus.toLowerCase()}.`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to change user status.'));
    } finally {
      setSaving(false);
    }
  }

  function beginPasswordReset(user) {
    setResettingUser(user);
    setResetPassword('');
    setConfirmResetPassword('');
    setErrorMessage('');
    setSuccessMessage('');
  }

  async function handlePasswordReset(event) {
    event.preventDefault();
    if (!resettingUser || resetPassword.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return;
    }

    if (confirmResetPassword && resetPassword !== confirmResetPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    const confirmed = await confirm({
      title: 'Reset user password?',
      description: `A new password will be set for ${resettingUser.name}. Share it with them securely and ask them to change it after signing in.`,
      confirmLabel: 'Reset password',
    });
    if (!confirmed) {
      return;
    }

    setSaving(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      await resetUserPassword(resettingUser.id, resetPassword);
      setSuccessMessage(`Password reset successfully for ${resettingUser.name}.`);
      setResettingUser(null);
      setResetPassword('');
      setConfirmResetPassword('');
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to reset user password.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section className="space-y-6">
      <PageHeader
        title="User management"
        subtitle="Create users and manage roles or account status for authorized platform access."
        actions={<Button variant="accent" onClick={() => setCreateOpen(true)}>Create user</Button>}
      />

      {errorMessage ? (
        <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300" role="alert">
          <span className="material-symbols-outlined text-rose-600 text-lg">error</span>
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300" role="status">
          <span className="material-symbols-outlined text-emerald-600 text-lg">check_circle</span>
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Modal open={createOpen} title="Create user" onClose={() => !saving && setCreateOpen(false)}>
        <form className="space-y-4" onSubmit={handleCreate} noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Full name"
              value={form.name}
              placeholder="e.g. Jane Doe"
              required
              disabled={saving}
              autoComplete="name"
              onChange={(event) => updateForm('name', event.target.value)}
            />
            <Input
              label="Email"
              type="email"
              value={form.email}
              placeholder="name@company.com"
              required
              disabled={saving}
              autoComplete="username"
              onChange={(event) => updateForm('email', event.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Role"
              placeholder=""
              value={form.role}
              disabled={saving}
              onChange={(event) => updateForm('role', event.target.value)}
            >
              {roleOptions.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </Select>
            <Select
              label="Status"
              placeholder=""
              value={form.status}
              disabled={saving}
              onChange={(event) => updateForm('status', event.target.value)}
            >
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <PasswordField
              label="Temporary password"
              name="password"
              value={form.password}
              placeholder="At least 8 characters"
              required
              minLength={8}
              disabled={saving}
              autoComplete="new-password"
              onChange={(event) => updateForm('password', event.target.value)}
            />
            <PasswordField
              label="Confirm temporary password"
              name="confirmPassword"
              value={form.confirmPassword}
              placeholder="Re-enter temporary password"
              autoComplete="new-password"
              required
              minLength={8}
              disabled={saving}
              onChange={(event) => updateForm('confirmPassword', event.target.value)}
            />
          </div>

          <div className="rounded-lg border border-outline-variant/30 bg-surface-container-low/50 p-3 text-xs text-on-surface-variant space-y-1">
            <div className="flex items-center gap-1.5 font-medium text-on-surface">
              <span className="material-symbols-outlined text-[15px] text-primary">security</span>
              <span>Account security policy</span>
            </div>
            <p className="leading-relaxed">
              Temporary password must be at least 8 characters. Passwords are securely hashed on the server and are never exposed in logs or API responses.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={saving || !form.name.trim() || !form.email.trim() || form.password.length < 8 || form.password !== form.confirmPassword}>
              Create user
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resettingUser)} title="Reset user access" onClose={() => !saving && setResettingUser(null)}>
        <form className="space-y-4" onSubmit={handlePasswordReset} noValidate>
          <p className="text-sm text-on-surface-variant">
            Set a new temporary password for <span className="font-semibold text-on-surface">{resettingUser?.name}</span> ({resettingUser?.email}).
          </p>
          <PasswordField
            label="New temporary password"
            aria-label="New temporary password"
            value={resetPassword}
            required
            minLength={8}
            disabled={saving}
            autoComplete="new-password"
            helperText="Minimum 8 characters. Password is securely hashed on the server."
            onChange={(event) => setResetPassword(event.target.value)}
          />
          <PasswordField
            label="Confirm temporary password"
            aria-label="Confirm temporary password"
            value={confirmResetPassword}
            autoComplete="new-password"
            required
            minLength={8}
            disabled={saving}
            placeholder="Re-enter password to verify"
            onChange={(event) => setConfirmResetPassword(event.target.value)}
          />
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setResettingUser(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={saving}
              disabled={saving || resetPassword.length < 8 || (Boolean(confirmResetPassword) && resetPassword !== confirmResetPassword)}
            >
              Reset password
            </Button>
          </div>
        </form>
      </Modal>

      <Card>
        <CardHeader>
          <h3 className="text-lg font-semibold">Users</h3>
          <p className="text-sm text-base-content/60">{activeUserCount} active account{activeUserCount === 1 ? '' : 's'}.</p>
        </CardHeader>
        <CardBody>
          <div className="mb-5 grid gap-3 md:grid-cols-3">
            <Input
              label="Search users"
              type="search"
              value={searchTerm}
              placeholder="Name or email"
              onChange={(event) => setSearchTerm(event.target.value)}
            />
            <Select label="Filter by role" placeholder="" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="">All roles</option>
              {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
            </Select>
            <Select label="Filter by status" placeholder="" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
            </Select>
          </div>
          {loading ? (
            <DataTable loading />
          ) : filteredUsers.length ? (
            <DataTable
              columns={[
                {
                  key: 'name',
                  header: 'Name',
                  accessor: (row) =>
                    editingId === row.id ? (
                      <Input
                        aria-label="User name"
                        value={editingUser?.name || ''}
                        onChange={(event) => setEditingUser((current) => ({ ...current, name: event.target.value }))}
                      />
                    ) : (
                      <span className="font-medium text-on-surface">{row.name}</span>
                    ),
                },
                {
                  key: 'email',
                  header: 'Email/Username',
                  accessor: (row) => (
                    <span className="font-mono text-xs text-base-content/70">{row.email}</span>
                  ),
                },
                {
                  key: 'role',
                  header: 'Role',
                  accessor: (row) =>
                    editingId === row.id ? (
                      <Select
                        aria-label="User role"
                        placeholder=""
                        value={editingUser?.role || row.role}
                        onChange={(event) => setEditingUser((current) => ({ ...current, role: event.target.value }))}
                      >
                        {roleOptions.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge variant={roleVariant(row.role)} className="badge-outline">
                        {row.role}
                      </Badge>
                    ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  accessor: (row) =>
                    editingId === row.id ? (
                      <Select
                        aria-label="User status"
                        placeholder=""
                        value={editingUser?.status || row.status}
                        onChange={(event) => setEditingUser((current) => ({ ...current, status: event.target.value }))}
                      >
                        {statusOptions.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Badge variant={statusVariant(row.status)} className="badge-outline">
                        {row.status}
                      </Badge>
                    ),
                },
                {
                  key: 'createdAt',
                  header: 'Created',
                  accessor: (row) => formatDate(row.createdAt),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  accessor: (row) =>
                    editingId === row.id ? (
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" loading={saving} disabled={saving} onClick={() => handleUpdate(row.id)}>
                          Save
                        </Button>
                        <Button size="sm" variant="ghost" disabled={saving} onClick={cancelEdit}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" disabled={saving || Boolean(editingId)} onClick={() => beginEdit(row)}>
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant={row.status === 'ACTIVE' ? 'ghost' : 'outline'}
                          disabled={saving || Boolean(editingId) || row.id === currentAdmin?.id}
                          title={row.id === currentAdmin?.id ? 'Cannot disable self' : `${row.status === 'ACTIVE' ? 'Disable' : 'Enable'} user account`}
                          onClick={() => handleToggleStatus(row)}
                        >
                          {row.status === 'ACTIVE' ? 'Disable' : 'Enable'}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={saving || Boolean(editingId)} onClick={() => beginPasswordReset(row)}>
                          Reset access
                        </Button>
                      </div>
                    ),
                },
              ]}
              rows={filteredUsers}
            />
          ) : (
            <EmptyState
              title={users.length ? 'No matching users' : 'No users'}
              description={users.length ? 'Adjust search or filters to find another account.' : 'Create the first managed account to grant platform access.'}
            />
          )}
        </CardBody>
      </Card>
      {dialog}
    </Section>
  );
}
