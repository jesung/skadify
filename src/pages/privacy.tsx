// The privacy page's stub: what skadify does with a model, what it keeps on this device (owner decisions 2 and 28;
// app/settings.ts) with the Remember switch and Forget, and §2.3's limits in short form. L9 replaces it with the full page
// (§9.11). No text names an API: check-dist forbids such strings in dist/.
import { useContext, useEffect, useState } from 'preact/hooks';
import { FORGET_AFTER, FORGET_BUTTON, REMEMBER_SWITCH } from '../app/copy/remember';
import {
  forgetSettings,
  loadSettings,
  rememberState,
  setRemembering,
  storedState,
  type RememberState,
  type StoredState,
} from '../app/settings';
import { COMMERCIAL_URL, LICENSE_URL, SOURCE_URL } from '../app/site';
import { StaticRender } from '../ui/staticRender';

type Shown = StoredState | 'forgotten' | 'failed' | 'off-failed';

/** What is stored now, read raw so a corrupt value can still be forgotten. A record past its limit is deleted first. */
const readStored = (): StoredState => {
  loadSettings();
  return storedState();
};

/**
 * The "Remember my choices on this device" switch (owner decision 28), what is saved now and Forget. The switch shows
 * the state read back after each change, never the click alone: a switch-off the browser refused says so.
 */
function SavedSettings() {
  const [state, setState] = useState<Shown>(readStored);
  const [remember, setRemember] = useState<RememberState>(() => rememberState());
  // Another tab (the app) may save or forget while this page is open: follow it.
  useEffect(() => {
    const onStorage = (): void => {
      setState(storedState());
      setRemember(rememberState());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const forget = (): void => {
    const done = forgetSettings();
    const now = storedState();
    setState(now === 'none' ? 'forgotten' : done === 'unavailable' || now === 'some' ? 'failed' : now);
  };
  const toggle = (on: boolean): RememberState => {
    const now = setRemembering(on);
    setRemember(now);
    const stored = storedState();
    setState(!on && now !== 'off' && stored !== 'unavailable' ? 'off-failed' : stored);
    return now;
  };
  return (
    <>
      <label class="remember-switch">
        <input
          type="checkbox"
          role="switch"
          data-testid="privacy-remember"
          checked={remember === 'on'}
          disabled={remember === 'unavailable'}
          autocomplete="off"
          onChange={(e) => {
            const input = e.currentTarget as HTMLInputElement;
            // Put the box where storage says, even when no state changes (a second refusal): no re-render would.
            input.checked = toggle(input.checked) === 'on';
          }}
        />{' '}
        {REMEMBER_SWITCH}
      </label>
      <p data-testid="privacy-storage-state" data-state={state}>
        {state === 'some' && (
          <>
            Your settings are saved in this browser.{' '}
            <button type="button" class="button" data-testid="privacy-forget" onClick={forget}>
              {FORGET_BUTTON}
            </button>{' '}
            {FORGET_AFTER}
          </>
        )}
        {state === 'failed' && (
          <>
            This browser did not let the site remove your settings. Clear this site’s data in your browser’s
            settings instead.{' '}
            <button type="button" class="button" data-testid="privacy-forget" onClick={forget}>
              Try again
            </button>
          </>
        )}
        {state === 'none' && 'Nothing is saved on this device.'}
        {state === 'forgotten' && `Forgotten. Nothing is saved on this device now. ${FORGET_AFTER}`}
        {state === 'off' && 'Remembering is off. Nothing is saved on this device, apart from the note that it is off.'}
        {state === 'off-failed' &&
          'Your settings were removed, but this browser did not let the site keep remembering switched off, so a later choice would be saved again. Clear this site’s data in your browser’s settings to stop it.'}
        {state === 'unavailable' && 'This browser does not let the site save anything, so nothing is saved.'}
      </p>
    </>
  );
}

export function PrivacyPage() {
  const inBuild = useContext(StaticRender);
  return (
    <>
      <h1 data-testid="page-title">Privacy</h1>
      <p>
        skadify opens, measures and changes your 3D model inside this browser tab. The model, and everything
        worked out from it, is never sent anywhere. No server receives your model: the site is a set of static
        files, and the host that serves them sees only the ordinary requests for those files.
      </p>
      <p>
        Every page carries a Content-Security-Policy that includes <code>connect-src 'none'</code>: your browser
        refuses every connection the page’s code tries to open to send or fetch data (fetch, XHR, WebSocket,
        EventSource, beacons). The privacy badge in the app’s header runs a self-test that shows this in your own
        browser. What the policy does not cover is listed below.
      </p>
      <h2 id="saved">Saved on this device</h2>
      <div data-testid="privacy-storage">
        <p>
          skadify remembers a few of your choices, so you do not answer the same questions for every part. They are
          kept in this browser’s own storage (localStorage; it is not a cookie and is never sent with a request).
          This is all of it:
        </p>
        <ul>
          <li>your board (Skadis, Multiboard or openGrid);</li>
          <li>the fit you chose for each board, the day you tested it, if you did, and its Spacing, if you set one;</li>
          <li>the thickness you set for your Skadis board, if it is not 5 mm;</li>
          <li>whether you chose “Don’t ask me again on this device” for that thickness;</li>
          <li>your answer to “How will you use it?”;</li>
          <li>whether you chose “Don’t show tips again”;</li>
          <li>the day you last changed one of these, so they can be deleted in time.</li>
        </ul>
        <p>
          It never keeps your model, its file name, its sizes or shape, or the side and top you picked. What is saved
          is never sent anywhere: the page can open no connection to send it (above). Nothing is saved until you
          change one of these choices. They are deleted the next time you open skadify 12 months or more after you
          last changed one.
        </p>
        <p>
          Remembering is on unless you switch it off here. Switching it off deletes what is saved; skadify then
          keeps only a note that remembering is off. Switching it back on removes that note.
        </p>
        <p>
          “{FORGET_BUTTON}” removes everything skadify saved and leaves remembering on. {FORGET_AFTER} Clearing this
          site’s data in your browser removes it as well.
        </p>
        {inBuild ? null : <SavedSettings />}
      </div>
      <h2 id="feedback">Feedback</h2>
      <p data-testid="privacy-feedback">
        The Feedback button opens a box that shows the exact text of a new GitHub issue: the app version, the wall
        system, connector, layout name, the export format and print position (once there is a download), the Slot fit
        and the Spacing you set when they are not 0 %, and the board thickness when it is not 5 mm, how much skadify
        narrowed the hooks when it did, your comment,
        and your file’s name only if you tick the box. Never the model, its sizes or its shape. Nothing is sent by
        skadify: “Open GitHub” is a plain link your browser follows in a new tab, and you choose whether to
        submit the issue there. Opening GitHub sends it this text, and a submitted issue is public under your
        GitHub account. You need a GitHub account.
      </p>
      <h2 id="licence">Licence</h2>
      <p data-testid="privacy-licence">
        skadify is © Jesung Park and free software: you may share and change it under the GNU Affero General Public
        License, version 3 only. It comes with no warranty. The{' '}
        <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
          licence
        </a>{' '}
        and the{' '}
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">
          source code
        </a>{' '}
        are on GitHub.{' '}
        <a href={COMMERCIAL_URL} target="_blank" rel="noopener noreferrer">
          Other terms
        </a>{' '}
        are available on request. The licences of the code skadify uses from others are in{' '}
        <a href="../THIRD_PARTY_LICENSES.txt">THIRD_PARTY_LICENSES.txt</a>.
      </p>
      <h2 id="limits">What this cannot protect against</h2>
      <ol data-testid="privacy-limits">
        <li>
          Workers take the policy from the host’s response headers, not from the page. Hosts that send this
          site’s headers (Cloudflare, Netlify) cover them. On a host that does not (GitHub Pages) they may
          be uncovered, and the guarantee rests on the code, its tests and the absence of any server that
          receives data.
        </li>
        <li>
          The policy does not govern loading the site’s own scripts, styles and images, so a malicious script
          could hide data in the address of such a request. The tests check that every request is for a file of
          the site, with no query string.
        </li>
        <li>The policy cannot stop a script from navigating away. The tests check that the page never leaves the site.</li>
        <li>
          A future version of the site could be malicious. The code is open source, the build is reproducible
          (<code>BUILD.txt</code>), and the self-test runs in your own browser.
        </li>
        <li>
          The host sees the ordinary requests for the site’s files, with your IP address and browser, and counts
          visits from its own logs. No address carries anything from your model.
        </li>
        <li>
          The policy does not govern WebRTC, the browser’s peer-to-peer connections. Where the browser supports
          it, the policy blocks them too; no code here uses them, and the page removes the browser’s WebRTC
          objects before anything else runs. A determined malicious dependency could still get those objects
          back from a new blank frame in a browser that does not block WebRTC.
        </li>
        <li>
          Browsers may look up the host names of links before a click. This is switched off, and the app and
          these pages link to no other site, apart from the Feedback link described above, the GitHub mark in the
          header, which opens skadify’s source, the licence section’s links to skadify on GitHub, the link to lock plugs
          on MakerWorld that the app offers, and the sources and links its “Did you know?” tips give; each is a plain link your
          browser follows only when you click it.
        </li>
      </ol>
    </>
  );
}
