// The download card's "printed sideways with supports" button (owner, 2027-01-01; DESIGN §6.12). Read by
// ui/GuidedLater.tsx and the Fit drawer: in the `steps` chunk. Not in copy/guidedLater.ts, which the help page loads.
export const SIDEWAYS = 'My model will be printed sideways with supports';
export const sidewaysBuilt = (built: string, by: string): string => `Hooks built ${built} wide, ${by} narrower.`;
