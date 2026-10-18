import { describe, expect, it } from 'vitest';
import { MediaProcessingError, failReasonOf, sharpFailure } from './media-errors';

describe('failReasonOf', () => {
  it('keeps the reason of a media processing error', () => {
    expect(failReasonOf(new MediaProcessingError('TOO_LONG', 'probe'))).toBe('TOO_LONG');
    expect(failReasonOf(new MediaProcessingError('UPLOAD_MISSING', 'read'))).toBe('UPLOAD_MISSING');
  });

  it('gives PROCESSING_ERROR for every other error', () => {
    expect(failReasonOf(new Error('boom'))).toBe('PROCESSING_ERROR');
    expect(failReasonOf('text')).toBe('PROCESSING_ERROR');
    expect(failReasonOf(null)).toBe('PROCESSING_ERROR');
  });

  it('never puts the message of the error in the reason', () => {
    const error = new MediaProcessingError('CORRUPT_FILE', 'decode', {
      cause: new Error('Maria.jpg is bad'),
    });
    expect(failReasonOf(error)).toBe('CORRUPT_FILE');
  });
});

describe('sharpFailure', () => {
  it('maps the pixel limit to TOO_LARGE, a time-out to PROCESSING_ERROR, and a decode error to CORRUPT_FILE', () => {
    expect(
      sharpFailure(new Error('Input image exceeds pixel limit'), 'image.metadata').reason,
    ).toBe('TOO_LARGE');
    expect(sharpFailure(new Error('timeout: 100% complete'), 'image.thumb').reason).toBe(
      'PROCESSING_ERROR',
    );
    expect(
      sharpFailure(new Error('VipsJpeg: Premature end of input file'), 'image.thumb').reason,
    ).toBe('CORRUPT_FILE');
  });

  it('keeps a media processing error as it is', () => {
    const error = new MediaProcessingError('TOO_LONG', 'probe');
    expect(sharpFailure(error, 'other')).toBe(error);
  });
});
