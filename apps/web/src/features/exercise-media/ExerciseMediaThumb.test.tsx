import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ExerciseMediaThumb } from './ExerciseMediaThumb.tsx';
import { imageMedia, variantUrl, videoMedia, youtubeMedia } from './fixtures.ts';

function thumb(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-media-thumb]')!;
}

describe('ExerciseMediaThumb', () => {
  it('shows the thumbnail of the first media in display order, with the name and caption as alt', async () => {
    const { container } = render(
      <ExerciseMediaThumb
        exerciseName="Agachamento"
        media={[
          imageMedia('b', { position: 1 }),
          imageMedia('a', { position: 0, caption: 'Posição inicial' }),
        ]}
      />,
    );
    const img = screen.getByRole('img', { name: 'Agachamento, Posição inicial' });
    expect(img).toHaveAttribute('src', variantUrl('a', 'thumb'));
    expect(thumb(container)).toHaveAttribute('data-media-thumb', 'image');
    await expectNoA11yViolations(container);
  });

  it('shows the poster with a play icon for a video and the YouTube thumbnail for a link', () => {
    const { container, rerender } = render(
      <ExerciseMediaThumb exerciseName="Remada" media={[videoMedia('v')]} />,
    );
    expect(screen.getByRole('img')).toHaveAttribute('src', variantUrl('v', 'poster'));
    expect(container.querySelector('[aria-hidden="true"] path')).not.toBeNull();
    rerender(<ExerciseMediaThumb exerciseName="Remada" media={[youtubeMedia('dQw4w9WgXcQ')]} />);
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
  });

  it('fills the square with the muscle-group icon when the exercise has no media', () => {
    const { container } = render(
      <ExerciseMediaThumb exerciseName="Supino" media={[]} primaryMuscles={['CHEST']} />,
    );
    expect(thumb(container)).toHaveAttribute('data-media-thumb', 'fallback');
    expect(container.querySelector('svg[data-region="upper"]')).not.toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('falls back to the icon when the file does not load (offline with an empty cache)', () => {
    const { container } = render(
      <ExerciseMediaThumb
        exerciseName="Supino"
        media={[imageMedia('a')]}
        primaryMuscles={['QUADRICEPS']}
      />,
    );
    fireEvent.error(screen.getByRole('img'));
    expect(thumb(container)).toHaveAttribute('data-media-thumb', 'fallback');
    expect(container.querySelector('svg[data-region="lower"]')).not.toBeNull();
  });

  it('gives an empty alt when the name is next to the thumbnail', () => {
    const { container } = render(
      <ExerciseMediaThumb exerciseName="Supino" media={[imageMedia('a')]} decorative />,
    );
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });
});
