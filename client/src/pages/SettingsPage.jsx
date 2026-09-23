import { useEffect, useState } from 'react';
import { getApiErrorMessage } from '../services/apiClient';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import Section from '../components/ui/Section';
import { fetchNotificationPreferences, updateNotificationPreferences } from '../services/settingsService';

const preferenceFields = [
  {
    key: 'uploads',
    label: 'Upload status',
    description: 'Notify when datasets are uploaded.',
  },
  {
    key: 'qualityAlerts',
    label: 'Quality alerts',
    description: 'Notify when parsing, validation, or quality issues appear.',
  },
  {
    key: 'reportStatus',
    label: 'Report status',
    description: 'Notify when reports are generated.',
  },
  {
    key: 'schemaChanges',
    label: 'Schema changes',
    description: 'Notify when schema changes are detected.',
  },
  {
    key: 'system',
    label: 'System notices',
    description: 'Notify for platform-level notices.',
  },
];

export default function SettingsPage() {
  const [preferences, setPreferences] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadPreferences() {
      setLoading(true);
      setErrorMessage('');

      try {
        const result = await fetchNotificationPreferences();
        if (active) {
          setPreferences(result);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'Unable to load settings.'));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadPreferences();

    return () => {
      active = false;
    };
  }, []);

  function togglePreference(key) {
    setPreferences((current) => ({
      ...current,
      [key]: !current?.[key],
    }));
    setSuccessMessage('');
    setErrorMessage('');
  }

  async function handleSave() {
    setSaving(true);
    setSuccessMessage('');
    setErrorMessage('');

    try {
      const result = await updateNotificationPreferences(preferences);
      setPreferences(result);
      setSuccessMessage('Notification preferences saved.');
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Unable to save settings.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section className="space-y-6">
      <PageHeader title="Settings" subtitle="Configure notification preferences for your workspace." />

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
        <CardHeader>
          <h3 className="text-lg font-semibold">Notification preferences</h3>
          <p className="text-sm text-base-content/60">Choose which in-app notifications appear in your workspace.</p>
        </CardHeader>
        <CardBody className="space-y-4">
          {loading ? (
            <div className="grid gap-3" aria-label="Loading settings">
              {[0, 1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-2xl bg-base-200/70" />)}
            </div>
          ) : preferences ? (
            <>
              <div className="grid gap-3">
                {preferenceFields.map((field) => (
                  <label
                    key={field.key}
                    className="flex items-start justify-between gap-4 rounded-2xl border border-base-300 bg-base-100 p-4"
                  >
                    <span>
                      <span className="block font-medium">{field.label}</span>
                      <span className="mt-1 block text-sm text-base-content/60">{field.description}</span>
                    </span>
                    <input
                      type="checkbox"
                      className="toggle toggle-primary"
                      checked={Boolean(preferences[field.key])}
                      onChange={() => togglePreference(field.key)}
                    />
                  </label>
                ))}
              </div>
              <div className="flex justify-end">
                <Button loading={saving} disabled={saving} onClick={handleSave}>
                  Save preferences
                </Button>
              </div>
            </>
          ) : (
            <EmptyState
              title="Settings unavailable"
              description="Notification preferences could not be loaded."
            />
          )}
        </CardBody>
      </Card>
    </Section>
  );
}
