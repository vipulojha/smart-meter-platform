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

export async function compareDatasetSchemas(leftUploadId, rightUploadId) {
  const response = await apiClient.get('/api/datasets/compare', {
    params: {
      leftUploadId,
      rightUploadId,
    },
  });

  return response.data.data;
}
