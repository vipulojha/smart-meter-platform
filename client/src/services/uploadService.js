import { apiClient } from './apiClient';

export async function fetchUploadPage({ page = 1, pageSize = 25 } = {}) {
  const response = await apiClient.get('/api/upload', { params: { page, pageSize } });
  return {
    items: response.data.data || [],
    pagination: response.data.pagination || { page, pageSize, total: 0, totalPages: 1 },
  };
}

export async function fetchUploads(options) {
  const response = await fetchUploadPage(options);
  return response.items;
}

export async function uploadFile(file, { onUploadProgress, onRetry, wait = delay } = {}) {
  const requestId = createUploadRequestId();

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await apiClient.post('/api/upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
          'X-Upload-Request-ID': requestId,
        },
        onUploadProgress,
      });
      return response.data;
    } catch (error) {
      if (attempt === 3 || !isTransientUploadError(error)) throw error;
      const delayMs = 500 * (2 ** (attempt - 1));
      onRetry?.({ attempt: attempt + 1, maxAttempts: 3, delayMs });
      await wait(delayMs);
    }
  }
}

export function isTransientUploadError(error) {
  const status = error?.response?.status || 0;
  return status === 0 || status === 408 || status >= 500;
}

function createUploadRequestId() {
  return globalThis.crypto?.randomUUID?.() || `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
