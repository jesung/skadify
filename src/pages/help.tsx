// The help page (§9.11): the steps of the guided flow at `/` as its step strip names them, the boards, the fit test,
// the printing advice, privacy in short and how to report a problem. Step names, button labels and the app's own
// sentences are imported from the copy modules, so the page cannot name a step or a button the app does not show (the
// Fit panel's and the fit test's lines are quoted instead, to keep the page well inside its 30 KB budget;
// test/unit/help.test.ts holds the quotes to the copy). It describes only what the app does today: nothing not yet
// shipped, no print position or supports advice (owner decision 37: the slicer decides),
// and no load rating (§1.2).
import { FIT_WORD } from '../app/copy/fit';
import { G_BOARD_HELP, G_DROP_CHOOSE, G_FLIP, G_LOOKS_GOOD, G_NOT_RIGHT, G_ROTATE_CCW, G_ROTATE_CW, G_SAMPLE_LABEL, G_STEPS } from '../app/copy/guided';
import { AFTER_HANG, AFTER_SLIDE, AFTER_SNAPS, G_AFTER_HELP, G_AS_FILED, G_USE_HELP, G_USE_SKIP, fitLink } from '../app/copy/guidedLater';
import { FOUND_SHOW, OLD_MOUNT_GO, OLD_MOUNT_LINK } from '../app/copy/oldMountNames';
import { USE_QUESTION } from '../app/copy/use';

const q = (text: string): string => `“${text}”`;
const fitWords = `${FIT_WORD.snug}, ${FIT_WORD.normal} or ${FIT_WORD.loose}`;
const samples = `${G_SAMPLE_LABEL.planter}, ${G_SAMPLE_LABEL['headphone-hanger']} and ${G_SAMPLE_LABEL.tray}`;

export function HelpPage() {
  return (
    <>
      <h1 data-testid="page-title">Help</h1>
      <p>
        skadify adds connectors to your 3D model so the part hangs on a wall board, then gives you a file to print.
        Everything happens in this browser tab: your model is never uploaded. To start, pick your board, then drop an
        STL, 3MF or OBJ file onto the page or use {q(G_DROP_CHOOSE)}, or try a sample.
      </p>

      <h2 id="steps">The steps</h2>
      <p>
        skadify makes each choice it can and shows it on your part. {q(G_LOOKS_GOOD)} goes on; {q(G_NOT_RIGHT)} lets you
        change it; Back goes back a card. The button at the top right of a card with more than a title shrinks it to its
        title, to see more of your part. A step you have done can be opened again from the step strip at the top.
      </p>
      <ol data-testid="help-steps">
        <li>
          <strong>{G_STEPS.board}</strong>: which board you have. {G_BOARD_HELP} Each board needs its own hooks or slots.
        </li>
        <li>
          <strong>{G_STEPS.part}</strong>: drop the file or use {q(G_DROP_CHOOSE)} (STL, 3MF or OBJ), or try one of the
          samples ({samples}). skadify repairs small faults in the mesh and checks that each body is a closed solid.
          When the file does not say its unit and the size looks wrong, it asks. A model whose only body has gaps
          skadify cannot close gets no download. Then skadify picks which way is up and which side goes against the
          board, and shows it. For a part with an opening (a bin, a tray, a cup) skadify first finds which way it
          opens, then suggests a side that keeps the opening facing up; for any other part, usually the largest flat
          side. A part that opens to the front, like a cubby, has the same shape as a bin lying down: skadify then
          suggests a side that turns the opening up. To change it, press {q(G_NOT_RIGHT)}, then click the side that goes
          on the board; {q(G_ROTATE_CCW)}, {q(G_ROTATE_CW)} and {q(G_FLIP)} turn the part on it. For a cubby, click its
          closed back panel. skadify notices the SKÅDIS-style connectors a part already has. When it is sure of them it
          asks whether to take them off first; when it is not, it says so where it shows how the part hangs.{' '}
          {q(FOUND_SHOW)} marks them in red, and nothing is removed until you press {q(OLD_MOUNT_GO)}. For any other
          connectors you don’t want, press {q(G_NOT_RIGHT)}, then {q(OLD_MOUNT_LINK)}, and click the surface they
          stand on: they are shown in red the same way. The side they stood on then goes on the board, if new
          connectors fit there. Both are marked Beta.
        </li>
        <li>
          <strong>{G_STEPS.use}</strong> (Skadis only): {q(USE_QUESTION)} {G_USE_HELP} {q(G_USE_SKIP)} leaves it to
          skadify.
        </li>
        <li>
          <strong>{G_STEPS.hooks}</strong> ({G_STEPS.slots} on Multiboard and openGrid): skadify picks where they go
          and shows them on your part. {q(G_NOT_RIGHT)} shows the other ways it can hold on, or lets you add, move or
          remove hooks or slots by hand, with Undo. With a mouse or the keyboard, pointing at a hook in that list rings
          it in the view, and the mouse over a hook in the view shades its row.
        </li>
        <li>
          <strong>{G_STEPS.download}</strong>: your part with its connectors, as 3MF or STL. {G_AS_FILED} Your slicer
          decides how to print it.
        </li>
      </ol>
      <p>
        Fit, how tight the connectors are, is not asked: skadify uses {FIT_WORD.normal}, or the fit remembered for your
        board. {q(fitLink(false))} on the download card ({q(fitLink(true))} on
        Multiboard and openGrid) opens it: {fitWords}. Printers differ a little. Too tight
        scrapes the board. Too loose wobbles. {q('Adjust…')} sets the number behind the word. Spacing spreads
        connectors that are far apart, for a print that shrank; on Multiboard and openGrid, Slot fit sets how tight the
        slots are.
      </p>
      <p>
        After the download: {G_AFTER_HELP} To hang it on Skadis: {AFTER_HANG} On Multiboard and openGrid:{' '}
        {AFTER_SNAPS} {AFTER_SLIDE}
      </p>

      <h2 id="boards">Wall systems</h2>
      <ul>
        <li>IKEA SKÅDIS: hooks that go into the board’s long holes.</li>
        <li>
          Multiboard and openGrid (Beta): slots on a backing plate, compatible with Multiconnect. They hang on
          Multiconnect snaps in your board; skadify makes no snaps or tiles.
        </li>
      </ul>
      <p>skadify is not affiliated with IKEA, Multiboard or openGrid.</p>

      <h2 id="fit-test">The fit test</h2>
      <p>
        A fit test is a few small test pieces. Print them once to find how tight hooks should be for your board and
        printer. Get it from the{' '}
        <a href="../fit-test/">fit test page</a>, which needs no model, or from Fit ({q(fitLink(false))} or{' '}
        {q(fitLink(true))} on the download card, then {q('Print a fit test first')}). Print the pieces, try each on your board, and note the
        letter that fits; if you are between two letters, take the looser one. The fit you pick on the fit test page
        is remembered for that board on this device, and the app uses it.
      </p>

      <h2 id="printing">Printing</h2>
      <ul>
        <li>
          Your download is the part as it lies in your file. Your slicer decides how to print it: check its preview
          before you print.
        </li>
        <li>
          Plastic shrinks as it cools, so on a wide part the outer connectors can end up a little too close together.
          If they bind, fix it once: Spacing in Fit, or shrinkage in your slicer, not both.
        </li>
        <li>PLA softens not far above a hot summer day. For a garage or a sunny window, try PETG.</li>
        <li>
          skadify makes no load or strength rating: check how your print holds before trusting it with anything that
          matters.
        </li>
      </ul>

      <h2 id="privacy">Privacy</h2>
      <p>
        skadify opens, measures and changes your model inside this tab, and never sends it, or anything worked out
        from it, anywhere. The site is static files with no server that receives data, and every page tells your
        browser to block any connection its code tries to open to send or fetch data. The site’s own files, and links
        you click, still load. The <a href="../privacy/">privacy page</a> says what is saved on this device, how
        Feedback works and what this cannot protect against.
      </p>

      <h2 id="f3d">My file is .f3d</h2>
      <p>
        A Fusion archive holds Fusion’s own format, which skadify cannot read. In Fusion, choose File &gt; Export,
        pick 3MF, and drop the exported file.
      </p>

      <h2 id="problem">Report a problem</h2>
      <p data-testid="help-feedback">
        Use the Feedback button at the top of every page. It shows the exact text of a new GitHub issue: the app
        version, your choices and your comment, never your model. “Open GitHub” opens it in a new tab, where you
        decide whether to submit it; you need a GitHub account, and a submitted issue is public.
      </p>
    </>
  );
}
