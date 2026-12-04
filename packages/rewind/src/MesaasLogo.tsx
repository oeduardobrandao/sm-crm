// The Mesaas logo inline, single tone (currentColor): the watermark's mark. No network, no <img>.
import { MESAAS_LOGO } from './mesaasLogoGeometry';

export function MesaasLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox={MESAAS_LOGO.viewBox}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {MESAAS_LOGO.paths.map((d, k) => (
        <path key={k} d={d} />
      ))}
      {MESAAS_LOGO.rects.map((r, k) => (
        <rect key={`r${k}`} x={r.x} y={r.y} width={r.w} height={r.h} />
      ))}
    </svg>
  );
}
