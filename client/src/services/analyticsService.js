import { apiClient } from './apiClient';

export async function fetchAnalyticsMetadata(uploadId) {
  const response = await apiClient.get(`/api/analytics/${uploadId}/metadata`);
  return response.data.data;
}

export async function fetchAnalyticsWorkspace(uploadId, sheet) {
  const response = await apiClient.get(`/api/analytics/${uploadId}/workspace`, { params: { sheet } });
  return response.data.data;
}

export async function fetchRecommendedVisuals(uploadId, sheet) {
  const response = await apiClient.get(`/api/analytics/${uploadId}/recommendations`, { params: { sheet } });
  return response.data.data;
}

export async function runAnalyticsQuery(uploadId, visual) {
  const response = await apiClient.post(`/api/analytics/${uploadId}/query`, visual);
  return response.data.data;
}

/**
 * Bounded, owner-scoped meter-level investigation. Filtering, searching, and
 * pagination happen on the server so the client never receives the full fleet
 * population just to filter it in memory.
 */
export async function fetchMeterDrilldown(uploadId, params = {}) {
  const response = await apiClient.get(`/api/analytics/${uploadId}/meter-drilldown`, { params });
  return response.data.data;
}

export async function persistAnalyticsWorkspace(uploadId, sheet, visuals) {
  const response = await apiClient.put(`/api/analytics/${uploadId}/workspace`, { sheet, visuals });
  return response.data.data;
}
