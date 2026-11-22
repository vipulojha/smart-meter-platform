import { useEffect, useState } from 'react';
import { getApiErrorMessage } from '../../services/apiClient';
import { fetchDatasetLineage } from '../../services/datasetService';
import Card, { CardBody, CardHeader } from '../ui/Card';
import Badge from '../ui/Badge';

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function formatCount(value) {
  return value === null || value === undefined ? '—' : Number(value).toLocaleString();
}

function operationLabel(operation) {
  if (operation === 'match_combine') return 'Match and combine';
  if (operation === 'append') return 'Append rows';
  return operation || 'New dataset';
}

function handlingExplanation(lineage) {
  if (lineage.operation === 'match_combine') {
    const grain = lineage.matchConfig?.grain;
    const retention = lineage.matchConfig?.retention;
    return `Rows were matched using the selected columns and combined side by side. ${
      grain === 'one_row_per_primary'
        ? 'One output row was kept for each row in the first dataset. Repeated matches from the second dataset were summarized using the selected method.'
        : 'One output row was kept for each match.'
    } ${
      retention === 'matched_only'
        ? 'Rows from the first dataset without a match were left out.'
        : 'Rows from the first dataset without a match were kept, with missing values for the second dataset.'
    }`;
  }
  return 'Rows from each source were stacked in the selected order. Duplicate rows were kept. If a source did not have a column, its rows have missing values in that column.';
}

export default function DatasetLineage({ uploadId }) {
  const [lineage, setLineage] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    async function loadLineage() {
      try {
        const result = await fetchDatasetLineage(uploadId);
        if (active) setLineage(result);
      } catch (error) {
      if (active) setErrorMessage(getApiErrorMessage(error, 'We couldn’t load where this dataset came from. Refresh the page and try again.'));
      } finally {
        if (active) setLoaded(true);
      }
    }
    loadLineage();
    return () => {
      active = false;
    };
  }, [uploadId]);

  if (!loaded || errorMessage || !lineage) {
    return null;
  }

  const counts = lineage.counts || {};
  const matchConfig = lineage.matchConfig || null;
  const appendConfig = lineage.appendConfig || null;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <span className="material-symbols-outlined text-primary text-lg" aria-hidden="true">account_tree</span>
          <h3 className="text-sm font-bold text-on-surface">Where this dataset came from</h3>
          <Badge variant="info">{operationLabel(lineage.operation)}</Badge>
        </div>
        <p className="mt-0.5 text-xs text-on-surface-variant">
          Created {formatDateTime(lineage.createdAt)} from the sources below. This is a historical snapshot; the file no longer depends on its sources.
        </p>
      </CardHeader>
      <CardBody className="space-y-3 p-4 pt-0">
        <ul className="space-y-2">
          {(lineage.sources || []).map((source, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2 text-xs text-base-content">
              <span className="font-semibold break-words">{source.originalName || 'Unnamed source'}</span>
              {source.worksheet ? <span className="text-base-content/60">› Sheet: {source.worksheet}</span> : null}
              <Badge variant={source.available ? 'success' : 'neutral'}>
                {source.available ? 'Source available' : 'Source removed'}
              </Badge>
            </li>
          ))}
        </ul>

        {matchConfig ? (
          <dl className="grid gap-2 text-xs text-base-content sm:grid-cols-2">
            <div>
              <dt className="text-base-content/60">Columns used to match rows</dt>
              <dd className="font-mono break-words">{matchConfig.leftColumn} ↔ {matchConfig.rightColumn}</dd>
            </div>
            <div>
              <dt className="text-base-content/60">How rows were kept</dt>
              <dd>{matchConfig.grain === 'one_row_per_primary' ? 'One row per row in the first dataset' : 'One row per match'} · {matchConfig.retention === 'matched_only' ? 'only rows with a match' : 'all rows from the first dataset'}</dd>
            </div>
            {matchConfig.aggregations?.length ? (
              <div className="sm:col-span-2">
              <dt className="text-base-content/60">How extra matches were summarized</dt>
                <dd>{matchConfig.aggregations.map((entry) => `${entry.outputColumn} = ${entry.operation}(${entry.sourceColumn})`).join('; ')}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {appendConfig ? (
          <dl className="grid gap-2 text-xs text-base-content sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-base-content/60">Columns included</dt>
              <dd>{(appendConfig.mappings || []).map((entry) => `source ${entry.sourceIndex + 1}.${entry.sourceColumn} → ${entry.outputColumn}`).join('; ') || '—'}</dd>
            </div>
            <div>
              <dt className="text-base-content/60">How rows were handled</dt>
              <dd>
                {appendConfig.typeConversions?.numbersToText ? 'Numbers converted to text where mixed. ' : ''}
                {appendConfig.cleaning?.excludeBlankRecords === false ? 'Blank records kept.' : 'Blank records excluded.'}
                {appendConfig.provenance?.include ? ` A source column was added: “${appendConfig.provenance.columnName}”.` : ''}
              </dd>
            </div>
          </dl>
        ) : null}

        <p className="text-xs text-base-content/70">{handlingExplanation(lineage)}</p>

        <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs text-base-content/70">
          <span>Input rows: {formatCount(counts.inputRecords)}</span>
          <span>Rows left out: {formatCount(counts.excludedRecords)}</span>
          <span>Rows without a match: {formatCount(counts.unmatchedRecords)}</span>
          <span>Output rows: {formatCount(counts.outputRecords)}</span>
        </div>

        <details className="rounded-lg border border-base-300 p-3 text-xs text-base-content/70">
          <summary className="cursor-pointer font-semibold text-base-content">Technical details</summary>
          <dl className="mt-2 space-y-1">
            <div>
              <dt className="text-base-content/60">Ordering</dt>
              <dd>{lineage.orderingPolicy || '—'}</dd>
            </div>
            <div>
              <dt className="text-base-content/60">Internal preview check</dt>
              <dd className="font-mono break-all">{lineage.validationFingerprint || '—'}</dd>
            </div>
          </dl>
        </details>
      </CardBody>
    </Card>
  );
}
