// The guided flow's own words (app/guided.ts). Plain and short; what skadify chose is said with the card that shows it.
export const G_STEPS = { board: 'Board', part: 'Your part', use: 'Use', hooks: 'Hooks', slots: 'Slots', download: 'Download' } as const;
export const G_STEPS_LABEL = 'Steps';

export const G_BOARD_HELP = 'Click the one that looks like yours.';
export const G_BOARD_LAST = 'From your last visit';

export const G_DROP_TITLE = 'Drop your model here';
export const G_DROP_HELP = 'It stays on this device.';
export const G_DROP_CHOOSE = 'Choose a file';
export const G_DROP_SAMPLES = 'Or try a sample:';
/** The sample models' buttons (app/sample.ts), in the order the card offers them. */
export const G_SAMPLE_LABEL = { planter: 'Wall planter', 'headphone-hanger': 'Headphone hanger', tray: 'Tray' } as const;
export const G_DROP_KEEP = 'Keep the part I have';
export const G_READING = 'Reading your file…';
export const G_WORKING = 'Working…';
/** The waiting card's own Cancel, while the work can be cancelled: the card's bar covers the status strip's. */
export const G_CANCEL = 'Cancel';
/** Work that was stopped or failed, with nothing under way: the card offers to start it again. */
export const G_STOPPED = 'That stopped before it finished.';
export const G_RETRY = 'Try again';
export const G_OTHER_FILE = 'Choose another file';
export const G_SIDE_LIST = 'Pick the side from a list';

export const G_LOOKS_GOOD = 'Looks good!';
export const G_NOT_RIGHT = 'No, this isn’t right';

export const G_SEAT_TITLE = 'Here’s how it will hang';
/** The seat as skadify chose it, with the side's own reason (`side.sideReason`: the opening, the largest side, …). */
export const seatHelp = (reason: string): string => `skadify picked this side and this way up: ${reason}`;
/** The seat after old connectors were removed, on the side they stood on (§6.6): it claims the side only. The way up
 *  is the removed lips' where they said one (§6.7; owner, 2026-12-25), else as for any part; the sentence does not say
 *  which. */
export const G_SEAT_CUT = 'skadify picked this side: it is where the old connectors were.';
export const G_SEAT_CHOSEN = 'This is the side and the way up you chose.';
export const G_BACK = 'Back';
/** The guided card's minimize button (owner decision 74), its accessible name while the card is whole, then small. */
export const G_CARD_MIN = 'Minimize this card';
export const G_CARD_SHOW = 'Show this card in full';
export const G_KEY_SIDE = 'Side on the board';
export const G_KEY_UP = 'Up';
export const keyExample = (slots: boolean): string => (slots ? 'Where the slots could go' : 'Where hooks could go');
export const G_FIX_TITLE = 'Click the side that goes on the board';
export const G_FIX_HELP = 'Drag to look around the part. The buttons below rotate it on the board.';
export const G_PICK_SIDE_HELP = 'skadify can’t tell which side is the back. Drag to look around, then click the side that goes on the board.';
export const G_SEAT_NO_HOOKS = 'No hooks fit on this side this way up. Click another side, or rotate it.';
export const G_ROTATE_CCW = 'Rotate 90° counterclockwise';
export const G_ROTATE_CW = 'Rotate 90° clockwise';
export const G_FLIP = 'Turn upside down (180°)';
export const G_ROTATE_CCW_SHORT = '↺ 90°';
export const G_ROTATE_CW_SHORT = '↻ 90°';
export const G_FLIP_SHORT = '⇅ 180°';
export const G_ROTATE_LABEL = 'Rotate the part on the board';

export const G_DONE = 'Done';
export const G_CLOSE = 'Close';
