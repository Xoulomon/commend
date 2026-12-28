import controls from '../../web/src/lib/ui/controls.css?inline';
import tokens from '../../web/src/lib/ui/tokens.css?inline';

/** The website's colours and controls, for the inside of a shadow root. */
export const css = `${tokens.replaceAll(':root', ':host')}\n${controls}
:host { font: 400 16px/1.5 var(--text); font-variant-numeric: tabular-nums; }
p { margin: 0; }`;
