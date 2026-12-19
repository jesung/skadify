// The fit-test page's entry. JSX-free, so no injected JSX-runtime import can run before lockdown.
import '../lockdown';
import { mountPage } from '../ui/PageShell';
import { FitTestPage } from './fitTest';

mountPage('fit-test', FitTestPage);
