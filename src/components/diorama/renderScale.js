// Garden render resolution policy.
//
// Measured on an Intel iGPU at devicePixelRatio 2: WebGL drawing took only
// 2-4.5 ms, but resolving and compositing the multisampled full-window canvas
// at swap time saturated the GPU process (~30 fps). High-DPI screens therefore
// render without MSAA at <= 1.5x, and the ratio steps down toward 1x while
// frames keep missing their budget, stepping back up after a cool-down.
//
// URL overrides: ?aa=1|0 forces MSAA, ?dpr=<cap> sets the pixel ratio cap,
// ?adaptive=0 pins the ratio.
export const DEFAULT_RATIO_CAP = 1.5;
const STEP = 0.25;
const WINDOW_FRAMES = 60;
const SLOW_FRAME_SEC = 0.022; // below ~45 fps
const SLOW_SHARE = 0.3;
const RAISE_COOLDOWN_MS = 20000;

export function createRenderScale(devicePixelRatio = 1, search = '') {
  const params = new URLSearchParams(search);
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  const cap = Number(params.get('dpr')) || DEFAULT_RATIO_CAP;
  const max = Math.max(0.75, Math.min(dpr, cap));
  const aaParam = params.get('aa');
  const antialias = aaParam === '1' ? true : aaParam === '0' ? false : dpr < 1.5;
  const adaptive = params.get('adaptive') !== '0';
  const min = Math.min(max, 1);
  let frames = 0;
  let slow = 0;
  let lastDrop = -Infinity;

  return {
    antialias,
    ratio: max,
    min,
    max,
    // Feed each garden frame interval (seconds). Returns true when the ratio
    // changed and the drawing buffer must be resized.
    observe(frameSec, now = 0) {
      if (!adaptive || !(frameSec > 0) || frameSec > 0.25) return false; // ignore stalls/background
      frames++;
      if (frameSec > SLOW_FRAME_SEC) slow++;
      if (frames < WINDOW_FRAMES) return false;
      const share = slow / frames;
      frames = 0;
      slow = 0;
      if (share > SLOW_SHARE && this.ratio > min) {
        this.ratio = Math.max(min, this.ratio - STEP);
        lastDrop = now;
        return true;
      }
      if (share === 0 && this.ratio < max && now - lastDrop > RAISE_COOLDOWN_MS) {
        this.ratio = Math.min(max, this.ratio + STEP);
        lastDrop = now; // probe one step per cool-down
        return true;
      }
      return false;
    },
  };
}
