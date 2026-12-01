import { useState } from 'react';

/** Zeitpunkt des ersten Renderns (stabil, damit Berechnungen rein bleiben). */
export function useNow(): number {
  const [now] = useState(() => Date.now());
  return now;
}
