import { useEffect, useMemo, useState } from 'react';
import { getApiErrorMessage } from '../services/apiClient';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import DataTable from '../components/ui/DataTable';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Select from '../components/ui/Select';
import EmptyState from '../components/ui/EmptyState';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService';

const statusOptions = [
  { value: '', label: 'All notifications' },
  { value: 'UNREAD', label: 'Unread' },
  { value: 'READ', label: 'Read' },
  { value: 'ARCHIVED', label: 'Archived' },
];

function formatDateTime(value) {
  if (!value) {
    return '—';
  }

  return new Date(value).toLocaleString();
}

function severityVariant(severity) {
  if (severity === 'success') return 'success';
  if (severity === 'warning') return 'warning';
  if (severity === 'error') return 'error';
  if (severity === 'info') return 'info';
  return 'neutral';
}

function statusVariant(status) {
  if (status === 'UNREAD') return 'info';
  if (status === 'READ') return 'success';
  if (status === 'ARCHIVED') return 'neutral';
  return 'neutral';
}

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadNotifications() {
      setLoading(true);
      setErrorMessage('');

      try {
        const rows = await fetchNotifications({
          status: statusFilter || undefined,
          limit: 100,
        });

        if (active) {
          setNotifications(rows);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'Unable to load notifications.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadNotifications();

    return () => {
      active = false;
    };
  }, [statusFilter]);

  const unreadCount = useMemo(
    () => notifications.filter((notification) => notification.status === 'UNREAD').length,
    [notifications],
  );

  async function handleMarkRead(notificationId) {
    setUpdatingId(notificationId);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const updated = await markNotificationRead(notificationId);
      setNotifications((current) =>
        current.map((notification) => (notification.id === updated.id ? updated : notification)),
      );
      setSuccessMessage('Notification marked as read.');
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to mark notification as read.'));
    } finally {
      setUpdatingId('');
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const result = await markAllNotificationsRead();
      setNotifications((current) =>
        current.map((notification) =>
          notification.status === 'UNREAD'
            ? {
                ...notification,
                status: 'READ',
                readAt: new Date().toISOString(),
              }
            : notification,
        ),
      );
      setSuccessMessage(`${result.modifiedCount ?? 0} notification${result.modifiedCount === 1 ? '' : 's'} marked as read.`);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to mark all notifications as read.'));
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Review upload, quality, schema, report, and system notifications from your workspace."
        actions={
          <Button
            variant="outline"
            loading={markingAll}
            disabled={markingAll || unreadCount === 0}
            onClick={handleMarkAllRead}
          >
            Mark all read
          </Button>
        }
      />

      {errorMessage ? (
        <div className="alert alert-error">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div className="alert alert-success">
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold">Notification center</h3>
            <p className="text-sm text-base-content/60">{unreadCount} unread in current view.</p>
          </div>
          <Select
            label="Filter"
            placeholder=""
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setSuccessMessage('');
              setErrorMessage('');
            }}
            className="w-full sm:w-64"
          >
            {statusOptions.map((option) => (
              <option key={option.label} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </CardHeader>
        <CardBody>
          {loading ? (
            <DataTable loading />
          ) : notifications.length ? (
            <DataTable
              columns={[
                {
                  key: 'title',
                  header: 'Notification',
                  accessor: (row) => (
                    <div className="space-y-1">
                      <p className="font-medium">{row.title}</p>
                      <p className="max-w-xl text-sm text-base-content/60">{row.message}</p>
                    </div>
                  ),
                },
                {
                  key: 'severity',
                  header: 'Severity',
                  accessor: (row) => (
                    <Badge variant={severityVariant(row.severity)} className="badge-outline">
                      {row.severity}
                    </Badge>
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
                  key: 'type',
                  header: 'Type',
                  accessor: 'type',
                },
                {
                  key: 'createdAt',
                  header: 'Created',
                  accessor: (row) => formatDateTime(row.createdAt),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  accessor: (row) =>
                    row.status === 'UNREAD' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={updatingId === row.id}
                        disabled={Boolean(updatingId)}
                        onClick={() => handleMarkRead(row.id)}
                      >
                        Mark read
                      </Button>
                    ) : (
                      <span className="text-sm text-base-content/50">No action</span>
                    ),
                },
              ]}
              rows={notifications}
            />
          ) : (
            <EmptyState
              title="No notifications"
              description="Upload and profiling events will appear here once notification rules create them."
            />
          )}
        </CardBody>
      </Card>
    </Section>
  );
}
