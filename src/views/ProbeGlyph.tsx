import type { ProbeGlyphKind } from '../lib/catalogMeta';

interface Props {
  kind: ProbeGlyphKind;
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** dashed glyph for approximate-orbit missions */
  approx?: boolean;
}

/**
 * Monochrome hairline spacecraft glyphs. They replace the old category-coloured
 * dots/shapes so colour is reserved for selection and emphasis.
 */
export default function ProbeGlyph({ kind, size = 16, strokeWidth = 1.35, className, approx = false }: Props) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={approx ? '2.4 2' : undefined}
      className={className}
      aria-hidden="true"
    >
      {kind === 'orbiter' && (
        <>
          <rect x="9.5" y="9" width="5" height="6" />
          <rect x="2" y="10.2" width="5.6" height="3.6" />
          <rect x="16.4" y="10.2" width="5.6" height="3.6" />
          <path d="M7.6 12h1.9M14.5 12h1.9" />
          <path d="M12 9V6.2M9.8 6.2h4.4" />
          <circle cx="12" cy="4.4" r="1.2" />
        </>
      )}
      {kind === 'flyby' && (
        <>
          <path d="M12 3.2c3.1 0 5.4 2.1 5.4 4.6H6.6c0-2.5 2.3-4.6 5.4-4.6z" />
          <path d="M12 7.8v7.4M8.4 15.2h7.2l-1.5 3.1h-4.2z" />
          <path d="M12 7.8 7.4 11M12 7.8l4.6 3.2" />
          <path d="M9.8 4.8h4.4" />
          <circle cx="12" cy="5.9" r="0.9" />
        </>
      )}
      {kind === 'rover' && (
        <>
          <path d="M4.5 12.5h13.2l1.4 4.2H5.9z" />
          <circle cx="7.4" cy="17.6" r="1.7" />
          <circle cx="14.8" cy="17.6" r="1.7" />
          <path d="M9.2 12.5V7.2M8 7.2h2.4" />
          <circle cx="9.2" cy="5.9" r="1.1" />
          <path d="M7 10.2 5.2 8.6M12.6 10.2l1.8-1.6" />
          <path d="M4.5 14.6h13.2" />
        </>
      )}
      {kind === 'observatory' && (
        <>
          <path d="M12 3.4 18.6 7.2v7.6L12 18.6 5.4 14.8V7.2z" />
          <path d="M12 6.4l4 2.3v4.6l-4 2.3-4-2.3V8.7z" />
          <path d="M12 8.6v6.4M8 9.8l8 4M16 9.8l-8 4" />
          <path d="M12 18.6v2.2M8.4 20.8h7.2" />
        </>
      )}
    </svg>
  );
}
