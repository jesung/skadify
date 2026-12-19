// "Tap" on coarse pointers, "Click" elsewhere (change 4). The UI reads `(pointer: coarse)` once per render
// (`ui/usePointer.ts`) and passes the word into the copy that names the gesture.
export type PointerVerb = 'Click' | 'Tap';

export const pointerVerb = (coarse: boolean): PointerVerb => (coarse ? 'Tap' : 'Click');
/** The verb in the middle of a sentence. */
export const lower = (verb: PointerVerb): string => verb.toLowerCase();
