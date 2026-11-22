import { apiClient } from './apiClient';

export async function previewMatchOperation(payload) {
  const response = await apiClient.post('/api/datasets/operations/match/preview', payload);
  return response.data.data;
}

export async function previewAppendOperation(payload) {
  const response = await apiClient.post('/api/datasets/operations/append/preview', payload);
  return response.data.data;
}

export async function createDerivedDataset(payload) {
  const response = await apiClient.post('/api/datasets/operations/derived', payload);
  return response.data.data;
}
