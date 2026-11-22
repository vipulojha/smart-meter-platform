import { assertCanAccessDataset } from './datasetAccessService.js';

/**
 * Read-only lineage for derived datasets.
 *
 * Returns the stored creation snapshot plus a per-source availability flag so
 * the UI can distinguish removed historical sources from a broken output.
 * The snapshot never contains filesystem paths; availability is computed
 * from the requester's own accessible datasets. Ordinary uploads have no
 * lineage and receive a null response instead of fabricated metadata.
 */
export async function getDatasetLineage(uploadId, access) {
  const upload = await assertCanAccessDataset(uploadId, access);
  const origin = upload.origin && upload.origin.kind === 'derived' ? upload.origin : null;
  if (!origin) {
    return null;
  }

  const sources = [];
  for (const source of origin.sources || []) {
    let available = false;
    if (source.datasetId) {
      try {
        available = Boolean(await assertCanAccessDataset(source.datasetId.toString(), access));
      } catch {
        available = false;
      }
    }
    sources.push({
      datasetId: source.datasetId ? source.datasetId.toString() : null,
      worksheet: source.worksheet || '',
      originalName: source.originalName || '',
      available,
    });
  }

  return {
    operation: origin.operation,
    createdAt: origin.createdAt || null,
    sources,
    matchConfig: origin.matchConfig || null,
    appendConfig: origin.appendConfig || null,
    counts: origin.counts || null,
    validationFingerprint: origin.validationFingerprint || null,
    orderingPolicy: origin.orderingPolicy || null,
  };
}
