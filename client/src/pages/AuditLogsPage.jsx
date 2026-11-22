import { useEffect, useState } from 'react';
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
import { fetchAuditLogs } from '../services/auditLogService';

const statusOptions = [
  { value: '', label: 'All statuses' },
  { value: 'SUCCESS', label: 'Success' },
  { value: 'FAILURE', label: 'Failure' },
];

function formatDateTime(value) {
  if (!value) {
    return '—';
  }

  return new Date(value).toLocaleString();
}

function statusVariant(status) {
  if (status === 'SUCCESS') return 'success';
  if (status === 'FAILURE') return 'error';
  return 'neutral';
}

function formatAction(action) {
  return String(action || '')
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [appliedActionFilter, setAppliedActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadAuditLogs() {
      setLoading(true);
      setErrorMessage('');

      try {
        const rows = await fetchAuditLogs({
          status: statusFilter || undefined,
          action: appliedActionFilter || undefined,
          limit: 100,
        });

        if (active) {
          setLogs(rows);
        }
      } catch (error) {
        if (active) {
          const message =
            error?.response?.status === 403
              ? 'Only administrators can view audit logs.'
              : getApiErrorMessage(error, 'Unable to load audit logs.');
          setErrorMessage(message);
          setLogs([]);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadAuditLogs();

    return () => {
      active = false;
    };
  }, [statusFilter, appliedActionFilter]);

  function applyActionFilter() {
    setAppliedActionFilter(actionFilter.trim());
  }

  function clearFilters() {
    setStatusFilter('');
    setActionFilter('');
    setAppliedActionFilter('');
    setErrorMessage('');
  }

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Audit logs"
        subtitle="Review authenticated platform activity, dataset operations, reports, and settings changes."
      />

      {errorMessage ? (
        <div className="alert alert-error">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h3 className="text-lg font-semibold">Activity trail</h3>
            <p className="text-sm text-base-content/60">
              Showing the latest {logs.length} audit event{logs.length === 1 ? '' : 's'}.
              {logs.length >= 100
                ? ' Older events beyond the latest 100 are not included; narrow the filters to find earlier activity.'
                : ''}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
            <Select
              label="Status"
              placeholder=""
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              {statusOptions.map((option) => (
                <option key={option.label} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Input
              label="Action"
              value={actionFilter}
              placeholder="Example: AUTH_LOGIN"
              onChange={(event) => setActionFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  applyActionFilter();
                }
              }}
            />
            <Button type="button" variant="outline" disabled={loading} onClick={applyActionFilter}>
              Apply
            </Button>
            <Button type="button" variant="ghost" disabled={loading} onClick={clearFilters}>
              Clear
            </Button>
          </div>
        </CardHeader>
        <CardBody>
          {loading ? (
            <DataTable loading />
          ) : logs.length ? (
            <DataTable
              columns={[
                {
                  key: 'createdAt',
                  header: 'Time',
                  accessor: (row) => formatDateTime(row.createdAt),
                },
                {
                  key: 'actor',
                  header: 'Actor',
                  accessor: (row) => row.actorEmail || row.actorId || 'System',
                },
                {
                  key: 'action',
                  header: 'Action',
                  accessor: (row) => (
                    <div className="space-y-1">
                      <p className="font-medium">{formatAction(row.action)}</p>
                      <p className="text-xs text-base-content/50">{row.action}</p>
                    </div>
                  ),
                },
                {
                  key: 'entity',
                  header: 'Entity',
                  accessor: (row) => (
                    <div className="space-y-1">
                      <p className="font-medium">{row.entityType}</p>
                      <p className="max-w-xs truncate text-xs text-base-content/50">{row.entityId || '—'}</p>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  accessor: (row) => (
                    <Badge variant={statusVariant(row.status)} className="badge-outline">
                      {row.status}
                    </Badge>
                  ),
                },
                {
                  key: 'source',
                  header: 'Source',
                  accessor: (row) => row.ipAddress || '—',
                },
              ]}
              rows={logs}
            />
          ) : (
            <EmptyState
              title="No audit logs"
              description="Platform activity will appear here after authenticated users sign in and perform auditable actions."
            />
          )}
        </CardBody>
      </Card>
    </Section>
  );
}
