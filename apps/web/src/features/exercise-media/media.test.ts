import { REPDB_ATTRIBUTION } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { imageMedia, repdbPair, variantUrl, videoMedia, youtubeMedia } from './fixtures.ts';
import {
  attributionsOf,
  bodyRegionOf,
  inDisplayOrder,
  isStartEndPair,
  mediaAlt,
  thumbSourceOf,
} from './media.ts';

describe('thumbSourceOf', () => {
  it('uses the thumbnail of an image, the poster of a video, and the YouTube thumbnail', () => {
    expect(thumbSourceOf(imageMedia('a'))).toEqual({
      url: variantUrl('a', 'thumb'),
      playable: false,
    });
    expect(thumbSourceOf(videoMedia('b'))).toEqual({
      url: variantUrl('b', 'poster'),
      playable: true,
    });
    expect(thumbSourceOf(youtubeMedia('dQw4w9WgXcQ'))).toEqual({
      url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      playable: true,
    });
  });

  it('gives null when the item has no usable file', () => {
    expect(thumbSourceOf(imageMedia('a', { variants: null }))).toBeNull();
    expect(thumbSourceOf(youtubeMedia('dQw4w9WgXcQ', { youtubeId: null }))).toBeNull();
  });
});

describe('display rules', () => {
  it('sorts by position, then by id', () => {
    const a = imageMedia('a', { position: 1 });
    const b = imageMedia('b', { position: 0 });
    expect(inDisplayOrder([a, b]).map((m) => m.id)).toEqual([b.id, a.id]);
  });

  it('writes the alt text as the exercise name plus the caption', () => {
    expect(mediaAlt('Agachamento', 'Posição inicial')).toBe('Agachamento, Posição inicial');
    expect(mediaAlt('Agachamento', '  ')).toBe('Agachamento');
    expect(mediaAlt('Agachamento', null)).toBe('Agachamento');
  });

  it('detects a pair of start and end images', () => {
    expect(isStartEndPair(repdbPair('c'))).toBe(true);
    expect(isStartEndPair([imageMedia('a'), imageMedia('b')])).toBe(false);
    expect(isStartEndPair([...repdbPair('c'), imageMedia('d', { caption: 'x' })])).toBe(false);
    expect(isStartEndPair([repdbPair('c')[0]!, videoMedia('v', { caption: 'x' })])).toBe(false);
  });

  it('lists each credit once', () => {
    expect(attributionsOf([...repdbPair('c'), imageMedia('d')])).toEqual([REPDB_ATTRIBUTION]);
  });

  it('maps the first primary muscle to a body region', () => {
    expect(bodyRegionOf(['CHEST'])).toBe('upper');
    expect(bodyRegionOf(['ABDOMINALS'])).toBe('core');
    expect(bodyRegionOf(['QUADRICEPS', 'CHEST'])).toBe('lower');
    expect(bodyRegionOf([])).toBe('full');
    expect(bodyRegionOf(undefined)).toBe('full');
  });
});
