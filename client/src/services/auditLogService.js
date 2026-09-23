import { apiClient } from './apiClient';

export async function fetchAuditLogs({ actorId, action, status, limit = 100 } = {}) {
  const response = await apiClient.get('/api/audit-logs', {
    params: {
      actorId,
      action,
      status,
      limit,
    },
  });

  return response.data?.data || [];
}
