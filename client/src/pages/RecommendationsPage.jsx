import { useEffect, useMemo, useState } from 'react';
import { getApiErrorMessage } from '../services/apiClient';
import { fetchUploads } from '../services/uploadService';
import { fetchDatasetRecommendations } from '../services/recommendationService';
import { useNavigate } from 'react-router-dom';
import Section from '../components/ui/Section';
import Card, { CardBody, CardHeader } from '../components/ui/Card';
import PageHeader from '../components/ui/PageHeader';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import EmptyState from '../components/ui/EmptyState';
import StatCard from '../components/ui/StatCard';

function severityVariant(severity) {
  if (severity === 'critical') return 'error';
  if (severity === 'warning') return 'warning';
  if (severity === 'info') return 'info';
  return 'neutral';
}

function confidenceVariant(confidence) {
  if (confidence === 'high') return 'success';
  if (confidence === 'medium') return 'warning';
  return 'neutral';
}

function formatDateTime(value) {
  if (!value) {
    return '—';
  }

  return new Date(value).toLocaleString();
}

export default function RecommendationsPage() {
  const navigate = useNavigate();
  const [uploads, setUploads] = useState([]);
  const [selectedUploadId, setSelectedUploadId] = useState('');
  const [recommendations, setRecommendations] = useState(null);
  const [loadingUploads, setLoadingUploads] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let active = true;

    async function loadUploads() {
      setLoadingUploads(true);
      setErrorMessage('');

      try {
        const rows = await fetchUploads();
        if (active) {
          setUploads(rows);
          setSelectedUploadId(rows[0]?.id || '');
        }
      } catch (error) {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'Unable to load datasets for recommendations.'));
        }
      } finally {
        if (active) {
          setLoadingUploads(false);
        }
      }
    }

    loadUploads();

    return () => {
      active = false;
    };
  }, []);

  const uploadOptions = useMemo(
    () => uploads.map((upload) => ({ value: upload.id, label: upload.originalName })),
    [uploads],
  );

  const selectedUpload = useMemo(
    () => uploads.find((upload) => upload.id === selectedUploadId),
    [uploads, selectedUploadId],
  );

  async function handleGenerate() {
    if (!selectedUploadId) {
      setErrorMessage('Select a dataset before generating recommendations.');
      return;
    }

    setGenerating(true);
    setErrorMessage('');
    setSuccessMessage('');
    setRecommendations(null);

    try {
      const result = await fetchDatasetRecommendations(selectedUploadId);
      setRecommendations(result);
      setSuccessMessage('Recommendations generated.');
    } catch (error) {
      const message =
        error?.response?.status === 403
          ? 'You do not have access to this dataset.'
          : getApiErrorMessage(error, 'Unable to generate recommendations.');
      setErrorMessage(message);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <Section className="space-y-6">
      <PageHeader
        title="Recommendations"
        subtitle="Get suggestions based on data quality, column changes, and unusual values."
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
        <CardHeader>
          <h3 className="text-lg font-semibold">Recommendation source</h3>
          <p className="text-sm text-base-content/60">Choose a profiled dataset and generate bounded operational guidance.</p>
        </CardHeader>
        <CardBody>
          {loadingUploads ? (
            <div className="h-24 animate-pulse rounded-2xl bg-base-200/70" aria-label="Loading datasets" />
          ) : uploads.length ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
              <Select
                label="Dataset"
                placeholder="Select a dataset"
                value={selectedUploadId}
                onChange={(event) => {
                  setSelectedUploadId(event.target.value);
                  setRecommendations(null);
                  setSuccessMessage('');
                  setErrorMessage('');
                }}
              >
                {uploadOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <Button loading={generating} disabled={generating || !selectedUploadId} onClick={handleGenerate}>
                Generate recommendations
              </Button>
            </div>
          ) : (
            <EmptyState
              title="No datasets available"
              description="Upload and profile a dataset before generating recommendations."
              actionLabel="Go to Upload"
              onAction={() => navigate('/upload')}
            />
          )}
        </CardBody>
      </Card>

      {recommendations ? (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatCard title="Recommendations" value={recommendations.summary.totalRecommendations} />
            <StatCard title="Critical" value={recommendations.summary.criticalCount} />
            <StatCard title="Warnings" value={recommendations.summary.warningCount} />
            <StatCard title="Quality" value={recommendations.summary.qualityScore == null ? '—' : `${recommendations.summary.qualityScore}%`} />
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-lg font-semibold">{recommendations.originalName}</h3>
                  <p className="text-sm text-base-content/60">
                    Generated {formatDateTime(recommendations.generatedAt)} from {recommendations.engine.description}
                  </p>
                </div>
                <Badge variant="info" className="badge-outline w-fit">
                  {recommendations.engine.type} {recommendations.engine.version}
                </Badge>
              </div>
            </CardHeader>
            <CardBody>
              {recommendations.recommendations.length ? (
                <div className="grid gap-4">
                  {recommendations.recommendations.map((recommendation) => (
                    <RecommendationCard key={recommendation.id} recommendation={recommendation} />
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No recommendations"
                  description="The selected dataset did not produce actionable recommendation signals."
                />
              )}
            </CardBody>
          </Card>
        </div>
      ) : selectedUpload ? (
        <Card>
          <CardBody>
            <EmptyState
              title="No recommendations generated"
              description={`Generate recommendations for ${selectedUpload.originalName} to review profile-driven actions.`}
            />
          </CardBody>
        </Card>
      ) : null}
    </Section>
  );
}

function RecommendationCard({ recommendation }) {
  return (
    <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Badge variant={severityVariant(recommendation.severity)} className="badge-outline">
              {recommendation.severity}
            </Badge>
            <Badge variant="neutral" className="badge-outline">
              {recommendation.category}
            </Badge>
            <Badge variant={confidenceVariant(recommendation.confidence)} className="badge-outline">
              {recommendation.confidence} confidence
            </Badge>
          </div>
          <h4 className="text-lg font-semibold">{recommendation.title}</h4>
          <p className="text-sm text-base-content/70">{recommendation.description}</p>
        </div>
        <p className="rounded-2xl bg-base-200 px-3 py-2 text-sm font-medium text-base-content/70">
          {recommendation.metric}
        </p>
      </div>
      <div className="mt-4 rounded-2xl border border-base-300 bg-base-200/60 p-3 text-sm text-base-content/70">
        {recommendation.action}
      </div>
    </div>
  );
}
