// The guided flow's words for the later steps' cards (ui/GuidedLater.tsx): in the `steps` chunk.
export { G_BACK, G_KEY_SIDE, G_LOOKS_GOOD, G_NOT_RIGHT, G_OTHER_FILE, G_RETRY, G_STOPPED } from './guided';

export const G_USE_HELP = 'skadify picks the hooks from your answer.';
export const G_USE_SKIP = 'Not sure, just pick for me';

export const hooksTitle = (slots: boolean): string => (slots ? 'Here’s where the slots go' : 'Here’s where the hooks go');
export const G_HOOKS_FINDING = 'Finding where they go…';
export const hooksLine = (name: string, reason: string | null): string => (reason ? `${name}: ${reason}.` : `${name}.`);
export const G_ALTS_TITLE = 'Pick another way to hold it';
export const G_ALTS_HELP = 'Click one to see it on your part.';
export const G_ALTS_OURS = 'skadify’s pick';
export const manualLink = (slots: boolean): string => (slots ? 'None of these: let me place the slots myself' : 'None of these: let me place the hooks myself');
export const G_OTHER_SIDE = 'Choose another side';

export const G_READY = 'Ready to print';
export const G_JOINING = 'Joining them to your part…';
export const downloadLabel = (format: string): string => `Download ${format}`;
export const G_ADJUST = 'Something to adjust?';
export const fitLink = (slots: boolean): string => (slots ? 'Slots too tight or loose' : 'Hooks too tight or loose');
export const G_AS_FILED = 'The part lies as it does in your file.';
export const formatLink = (format: string): string => `${format} instead`;
export const G_TRY_ANOTHER = 'Try another arrangement';
export const savedTitle = (fileName: string): string => `Saved ${fileName}`;
export const G_AFTER_HELP = 'Open it in your slicer and check the preview before you print.';
// How to hang the part, which the help page says (the After panel's words, combined spec §12): Skadis, then the slot
// boards.
export const AFTER_HANG = 'Tip the top toward the board, push the hooks into the holes and lower it until it sits.';
export const AFTER_SNAPS = 'Push Multiconnect snaps into your board where the slots sit.';
export const AFTER_SLIDE = 'Hold the part just above them and slide it down until it stops.';
export const G_ANOTHER = 'Hang another part';
export const keyHooks = (slots: boolean): string => (slots ? 'What skadify adds' : 'Hooks skadify adds');
