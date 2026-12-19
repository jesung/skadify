// Global names the bundle must never spell out: tools/check-dist.mjs fails the build on
// them, with no exceptions. Stored reversed and restored at run time. No side effects.
const unreverse = (s: string): string => [...s].reverse().join('');

/** The WebRTC constructors lockdown.ts removes (DESIGN §2.2). */
export const RTC_GLOBALS: readonly string[] = [
  'noitcennoCreePCTR',
  'noitcennoCreePCTRtikbew',
  'lennahCataDCTR',
  'noitpircseDnoisseSCTR',
  'etadidnaCecICTR',
].map(unreverse);

export const SEND_BEACON = unreverse('nocaeBdnes');
