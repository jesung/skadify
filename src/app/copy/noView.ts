// The page in the cards' place when the 3D view cannot start (owner decision 59, 2026-12-18: "if there is no 3d view,
// then the tool is worthless"; DESIGN §9.3's full-page explanation). The browsers' own words for their settings, from
// their help pages as read on 2026-12-19: Firefox's from Mozilla's support article; Chrome's from Google's Chrome
// community answers (Google's own article was not found); Apple's Lockdown Mode steps from its support article, which
// says only that "certain complex web technologies are blocked". Edge's path was not found: it is named generally.

export const NO_VIEW_TITLE = 'skadify needs a 3D view';
export const NO_VIEW_LEAD =
  'This browser didn’t give the page 3D graphics (WebGL 2). skadify shows you your part, the side that goes against the board and the hooks in 3D, so it can’t go on without them.';
export const NO_VIEW_STEPS = 'To turn 3D graphics on:';
export const NO_VIEW_BROWSERS: readonly { name: string; how: string }[] = [
  { name: 'Chrome', how: 'Settings › System › turn on “Use graphics acceleration when available”, then Relaunch.' },
  {
    name: 'Firefox',
    how: 'Settings › General › Performance: untick “Use recommended performance settings”, tick “Use hardware acceleration when available”, then restart Firefox.',
  },
  {
    name: 'Safari with Lockdown Mode on',
    how: 'Lockdown Mode blocks some web technologies. To turn it off for this site: on an iPhone or iPad, open the page menu › Website Settings and turn off Lockdown Mode; on a Mac, Safari › Settings for skadify.app, and untick “Enable Lockdown Mode”.',
  },
  { name: 'Edge and other browsers', how: 'look for “graphics acceleration” or “hardware acceleration” in the browser’s settings, turn it on, and restart the browser.' },
];
export const NO_VIEW_STILL = 'If it’s already on, updating the browser or your graphics driver, or trying another browser, often helps.';
/** The view's own code did not load or start (a dropped connection, or a fault): a reload usually brings it. */
export const VIEW_FAILED_TITLE = 'The 3D view didn’t load';
export const VIEW_FAILED_LEAD = 'skadify shows you your part in 3D and can’t go on without it. Reloading the page usually fixes this.';
export { VIEW_RELOAD as VIEW_FAILED_RELOAD } from '../strings';
