// The agency's small round logo next to its credit on a client rewind (header byline, intro text,
// summary footer). Loaded in CORS mode like every logo of the player; gone if it fails to load,
// so the credit falls back to the name alone.
import { useState } from 'react';

export function AgencyLogo({ src }: { src: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  return (
    <img
      className="rw-agency-logo"
      src={src}
      alt=""
      crossOrigin="anonymous"
      onError={() => setFailed(src)}
    />
  );
}
