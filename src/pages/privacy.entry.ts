// The privacy page's entry. JSX-free, so no injected JSX-runtime import can run before lockdown.
import '../lockdown';
import { mountPage } from '../ui/PageShell';
import { PrivacyPage } from './privacy';

mountPage('privacy', PrivacyPage);
