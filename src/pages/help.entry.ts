// The help page's entry. JSX-free, so no injected JSX-runtime import can run before lockdown.
import '../lockdown';
import { mountPage } from '../ui/PageShell';
import { HelpPage } from './help';

mountPage('help', HelpPage);
