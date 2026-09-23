import { apiClient } from './apiClient';

export async function fetchDatasetRecommendations(uploadId) {
  const response = await apiClient.get(`/api/recommendations/datasets/${uploadId}`);
  return response.data?.data;
}
