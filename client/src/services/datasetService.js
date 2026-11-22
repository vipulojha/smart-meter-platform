import { apiClient } from './apiClient';

export async function fetchDatasetPreview(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}/preview`);
  return response.data.data;
}

export async function fetchDatasetSchema(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}/schema`);
  return response.data.data;
}

export async function fetchDatasetProfile(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}/profile`);
  return response.data.data;
}

export async function fetchDatasetColumns(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}/columns`);
  return response.data.data;
}

export async function fetchDatasetLineage(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}/lineage`);
  return response.data.data.lineage;
}

export async function compareDatasetSchemas(leftUploadId, rightUploadId) {
  const response = await apiClient.get('/api/datasets/compare', {
    params: {
      leftUploadId,
      rightUploadId,
    },
  });

  return response.data.data;
}

export async function fetchDatasetDetails(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}`);
  return response.data.data;
}

export async function fetchDatasetGrants(uploadId) {
  const response = await apiClient.get(`/api/datasets/${uploadId}/grants`);
  return response.data.data;
}

export async function createDatasetGrant(uploadId, { recipientEmail, expiresAt }) {
  const response = await apiClient.post(`/api/datasets/${uploadId}/grants`, { recipientEmail, expiresAt: expiresAt || null });
  return response.data.data;
}

export async function revokeDatasetGrant(uploadId, grantId) {
  const response = await apiClient.delete(`/api/datasets/${uploadId}/grants/${grantId}`);
  return response.data.data;
}
