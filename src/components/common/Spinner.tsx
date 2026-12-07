// Brand spinner: a soft track with a rotating accent arc. Decorative by default
// (aria-hidden); the surrounding element carries the role="status" text.
const SIZES = { xs: 14, sm: 16, md: 28, lg: 40 } as const;

export default function Spinner({ size = "sm", className = "" }: { size?: keyof typeof SIZES; className?: string }) {
  const px = SIZES[size];
  const stroke = px >= 28 ? 3 : 2.5;
  const r = (24 - stroke) / 2;
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 animate-spin motion-reduce:animate-[spin_2.5s_linear_infinite] ${className}`}
      aria-hidden
    >
      <circle cx="12" cy="12" r={r} stroke="currentColor" strokeWidth={stroke} className="opacity-20" />
      <path d={`M12 ${12 - r} a ${r} ${r} 0 0 1 ${r} ${r}`} stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" />
    </svg>
  );
}
