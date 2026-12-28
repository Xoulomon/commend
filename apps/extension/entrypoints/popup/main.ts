import '@fontsource-variable/sofia-sans/wght.css';
import '@fontsource-variable/sofia-sans-extra-condensed/wght.css';
import '../../../web/src/lib/ui/tokens.css';
import '../../../web/src/lib/ui/controls.css';
import { mount } from 'svelte';
import Popup from './Popup.svelte';

mount(Popup, { target: document.body });
