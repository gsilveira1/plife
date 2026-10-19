import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MediaDisabledNotice } from './MediaDisabledNotice.tsx';
import { UploaderFeedback } from './MediaUploaderParts.tsx';

const NOTICE = 'A mídia está desativada neste ambiente.';

/**
 * P2-W17 (WCAG 4.1.3): a screen reader reads a status region when its text changes. A region that the
 * page adds with its text already in it may stay silent. Thus the region is in the DOM first, and the
 * text goes into it after that.
 */
describe('MediaDisabledNotice (P2-W17)', () => {
  it('renders an empty status region first, and then puts the text into it', async () => {
    const first = renderToStaticMarkup(<MediaDisabledNotice />);
    expect(first).toContain('role="status"');
    expect(first).not.toContain(NOTICE);

    render(<MediaDisabledNotice />);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    await vi.waitFor(() => expect(region).toHaveTextContent(NOTICE));
  });

  it('UploaderFeedback keeps the status region mounted when the media is on', async () => {
    const { rerender } = render(<UploaderFeedback mediaOff={false} error={null} />);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    rerender(<UploaderFeedback mediaOff error={null} />);
    expect(screen.getByRole('status')).toBe(region);
    await vi.waitFor(() => expect(region).toHaveTextContent(NOTICE));
  });
});
