// The demo as one file that opens by double click (scripts/build-demo.mjs): the test page with its
// invented cards and its test profile. There is no game server behind a file, so playing with
// friends does not work from it.
import '../ui/theme.css';

Object.assign(globalThis, { proxyTableDemo: true });
// Only now: main.ts starts as soon as it loads.
void import('../main.js');
