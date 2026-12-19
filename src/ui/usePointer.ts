import { useEffect, useState } from 'preact/hooks';
import { pointerVerb, type PointerVerb } from '../app/copy/pointer';

const QUERY = '(pointer: coarse)';

/** "Tap" while the primary pointer is coarse, "Click" otherwise (change 4); follows the media query. */
export function usePointerVerb(): PointerVerb {
  const media = typeof matchMedia === 'function' ? matchMedia(QUERY) : null;
  const [coarse, setCoarse] = useState(media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const update = (): void => setCoarse(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return pointerVerb(coarse);
}
