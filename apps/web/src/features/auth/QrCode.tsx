import { useMemo } from 'react';
import { encode } from 'uqr';

export interface QrCodeProps {
  value: string;
  /** Accessible name of the image. */
  label: string;
}

/** The quiet zone of the QR standard: 4 modules on each side. */
const QUIET_ZONE = 4;

/**
 * QR code as an inline SVG, one path for all the dark modules. The colors stay black on white in the two
 * themes, because a camera cannot read a QR code with inverted colors.
 */
export function QrCode({ value, label }: QrCodeProps) {
  const { size, path } = useMemo(() => {
    const qr = encode(value, { border: QUIET_ZONE });
    const parts: string[] = [];
    qr.data.forEach((row, y) =>
      row.forEach((dark, x) => {
        if (dark) parts.push(`M${x} ${y}h1v1h-1z`);
      }),
    );
    return { size: qr.size, path: parts.join('') };
  }, [value]);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="mx-auto size-48 rounded-card bg-white text-black"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
