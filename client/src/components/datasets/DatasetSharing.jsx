import { useCallback, useEffect, useState } from 'react';
import { getApiErrorMessage } from '../../services/apiClient';
import {
  createDatasetGrant,
  fetchDatasetDetails,
  fetchDatasetGrants,
  revokeDatasetGrant,
} from '../../services/datasetService';
import Card, { CardBody, CardHeader } from '../ui/Card';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import Input from '../ui/Input';

function formatDate(value) {
  if (!value) return 'No expiry';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

/**
 * Owner-only read-only sharing. Recipients see a notice instead; the server
 * rejects grant changes from anyone but the owner regardless of what is shown.
 */
export default function DatasetSharing({ uploadId }) {
  const [access, setAccess] = useState(null);
  const [grants, setGrants] = useState([]);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const loadGrants = useCallback(async () => {
    setGrants(await fetchDatasetGrants(uploadId));
  }, [uploadId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const details = await fetchDatasetDetails(uploadId);
        if (!active) return;
        setAccess(details.access);
        if (details.access === 'owner') {
          const rows = await fetchDatasetGrants(uploadId);
          if (active) setGrants(rows);
        }
      } catch (error) {
        if (active) setErrorMessage(getApiErrorMessage(error, 'We couldn’t load sharing for this dataset.'));
      }
    })();
    return () => {
      active = false;
    };
  }, [uploadId]);

  async function handleGrant(event) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const grant = await createDatasetGrant(uploadId, {
        recipientEmail: recipientEmail.trim(),
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : null,
      });
      setRecipientEmail('');
      setExpiresAt('');
      setStatusMessage(`Read-only access granted to ${grant.recipient?.email || 'the recipient'}.`);
      await loadGrants();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We couldn’t share this dataset. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(grant) {
    setRevokingId(grant.id);
    setErrorMessage('');
    setStatusMessage('');
    try {
      await revokeDatasetGrant(uploadId, grant.id);
      setStatusMessage(`Access revoked for ${grant.recipient?.email || 'the recipient'}.`);
      await loadGrants();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'We couldn’t revoke access. Try again.'));
    } finally {
      setRevokingId('');
    }
  }

  if (access === 'shared') {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-base-content/70" role="note">
            <Badge variant="info" size="xs">Shared with you</Badge>{' '}
            The owner gave you read-only access. You can view, analyze, and report on this dataset, but you cannot change or re-share it.
          </p>
        </CardBody>
      </Card>
    );
  }

  if (access !== 'owner') {
    return errorMessage ? <p className="text-sm text-error" role="alert">{errorMessage}</p> : null;
  }

  return (
    <Card>
      <CardHeader>
        <h3 className="text-base font-semibold text-base-content">Sharing</h3>
        <p className="text-xs text-base-content/60">
          Only you can see this dataset. Give a specific person read-only access, and revoke it at any time.
        </p>
      </CardHeader>
      <CardBody className="space-y-4">
        <form className="grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_auto] md:items-end" onSubmit={handleGrant}>
          <Input
            label="Recipient email"
            type="email"
            required
            value={recipientEmail}
            onChange={(event) => setRecipientEmail(event.target.value)}
            disabled={busy}
          />
          <Input
            label="Expires (optional)"
            type="date"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            disabled={busy}
          />
          <Button type="submit" loading={busy} disabled={busy || !recipientEmail.trim()}>
            Grant read access
          </Button>
        </form>

        {errorMessage ? <p className="text-sm text-error" role="alert">{errorMessage}</p> : null}
        {statusMessage ? <p className="text-sm text-success" role="status">{statusMessage}</p> : null}

        {grants.length ? (
          <ul className="divide-y divide-outline-variant/30" aria-label="People with access">
            {grants.map((grant) => (
              <li key={grant.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="text-sm">
                  <span className="font-medium">{grant.recipient?.email || 'Unknown user'}</span>{' '}
                  <Badge variant="neutral" size="xs">Read only</Badge>
                  <span className="ml-2 text-xs text-base-content/60">{formatDate(grant.expiresAt)}</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  loading={revokingId === grant.id}
                  disabled={Boolean(revokingId)}
                  onClick={() => handleRevoke(grant)}
                  aria-label={`Revoke access for ${grant.recipient?.email || 'recipient'}`}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-base-content/60">This dataset is not shared with anyone.</p>
        )}
      </CardBody>
    </Card>
  );
}
