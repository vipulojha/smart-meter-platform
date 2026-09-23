// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn());
const get = vi.hoisted(() => vi.fn());

vi.mock('./apiClient', () => ({
  apiClient: { get, post },
}));

import { fetchUploadPage, uploadFile } from './uploadService';

test('requests a bounded upload-history page', async () => {
  get.mockResolvedValue({ data: { data: [{ id: 'dataset-1' }], pagination: { page: 2, pageSize: 25, total: 30, totalPages: 2 } } });
  const result = await fetchUploadPage({ page: 2, pageSize: 25 });
  expect(get).toHaveBeenCalledWith('/api/upload', { params: { page: 2, pageSize: 25 } });
  expect(result.pagination.total).toBe(30);
});

describe('upload retry', () => {
  beforeEach(() => {
    post.mockReset();
  });

  test('retries transient failures with exponential backoff and one request id', async () => {
    post
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockRejectedValueOnce({ response: { status: 500 } })
      .mockResolvedValueOnce({ data: { data: { id: 'dataset-1' } } });
    const waits = [];
    const retries = [];

    const result = await uploadFile(new window.File(['a,b\n1,2'], 'data.csv'), {
      wait: async (ms) => waits.push(ms),
      onRetry: (state) => retries.push(state),
    });

    expect(result.data.id).toBe('dataset-1');
    expect(waits).toEqual([500, 1000]);
    expect(retries.map(({ attempt }) => attempt)).toEqual([2, 3]);
    expect(post).toHaveBeenCalledTimes(3);
    const requestIds = post.mock.calls.map(([, , config]) => config.headers['X-Upload-Request-ID']);
    expect(new Set(requestIds).size).toBe(1);
  });

  test.each([400, 401, 403, 413, 422])('does not retry HTTP %s failures', async (status) => {
    post.mockRejectedValue({ response: { status } });
    const wait = vi.fn();

    await expect(uploadFile(new window.File(['bad'], 'bad.csv'), { wait })).rejects.toMatchObject({
      response: { status },
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  test('stops after three permanent transient failures', async () => {
    post.mockRejectedValue({ response: { status: 503 } });
    const wait = vi.fn().mockResolvedValue(undefined);

    await expect(uploadFile(new window.File(['a,b'], 'data.csv'), { wait })).rejects.toMatchObject({
      response: { status: 503 },
    });
    expect(post).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });
});
