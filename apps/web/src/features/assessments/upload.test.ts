import { describe, expect, it, vi } from 'vitest';
import type { HttpClient } from '../../services/http.ts';
import { UploadError, uploadImage } from './upload.ts';

interface FakeXhr {
  open: ReturnType<typeof vi.fn>;
  setRequestHeader: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  upload: { onprogress: ((e: ProgressEvent) => void) | null };
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  status: number;
}

function fakeXhr(status: number, fail = false): FakeXhr {
  const xhr: FakeXhr = {
    open: vi.fn(),
    setRequestHeader: vi.fn(),
    send: vi.fn(),
    upload: { onprogress: null },
    onload: null,
    onerror: null,
    onabort: null,
    status,
  };
  xhr.send.mockImplementation(() => {
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 } as ProgressEvent);
    if (fail) xhr.onerror?.();
    else xhr.onload?.();
  });
  return xhr;
}

const target = {
  key: 'tenants/t/POSTURE_PHOTO/a.jpg',
  uploadUrl: 'http://localhost:3000/v1/media/local/tenants/t/POSTURE_PHOTO/a.jpg?exp=1&sig=s',
  headers: { 'content-type': 'image/jpeg' },
  expiresAt: '2026-10-17T12:15:00.000Z',
};

describe('uploadImage', () => {
  it('asks the API for a target, PUTs the file with the headers, and reports progress', async () => {
    const post = vi.fn().mockResolvedValue(target);
    const http = { post } as unknown as HttpClient;
    const xhr = fakeXhr(200);
    const progress: number[] = [];
    const file = new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' });
    const key = await uploadImage(http, file, {
      purpose: 'POSTURE_PHOTO',
      onProgress: (p) => progress.push(p),
      xhr: () => xhr as unknown as XMLHttpRequest,
    });
    expect(key).toBe(target.key);
    expect(post).toHaveBeenCalledWith(
      '/v1/media/uploads',
      { purpose: 'POSTURE_PHOTO', contentType: 'image/jpeg', sizeBytes: 3 },
      expect.objectContaining({ schema: expect.anything() }),
    );
    expect(xhr.open).toHaveBeenCalledWith('PUT', target.uploadUrl);
    expect(xhr.setRequestHeader).toHaveBeenCalledWith('content-type', 'image/jpeg');
    expect(xhr.send).toHaveBeenCalledWith(file);
    expect(progress).toEqual([50, 100]);
  });

  it('rejects a wrong type or an empty file before any request', async () => {
    const post = vi.fn();
    const http = { post } as unknown as HttpClient;
    await expect(
      uploadImage(http, new File(['x'], 'a.gif', { type: 'image/gif' }), {
        purpose: 'POSTURE_PHOTO',
      }),
    ).rejects.toMatchObject({ reason: 'type' });
    await expect(
      uploadImage(http, new File([], 'a.jpg', { type: 'image/jpeg' }), {
        purpose: 'POSTURE_PHOTO',
      }),
    ).rejects.toMatchObject({ reason: 'size' });
    expect(post).not.toHaveBeenCalled();
  });

  it('surfaces a rejected PUT and a network failure as UploadError', async () => {
    const http = { post: vi.fn().mockResolvedValue(target) } as unknown as HttpClient;
    const file = new File(['abc'], 'a.jpg', { type: 'image/jpeg' });
    await expect(
      uploadImage(http, file, {
        purpose: 'POSTURE_PHOTO',
        xhr: () => fakeXhr(403) as unknown as XMLHttpRequest,
      }),
    ).rejects.toMatchObject({ reason: 'rejected', status: 403 });
    const error = await uploadImage(http, file, {
      purpose: 'POSTURE_PHOTO',
      xhr: () => fakeXhr(0, true) as unknown as XMLHttpRequest,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadError);
    expect((error as UploadError).reason).toBe('network');
  });
});
