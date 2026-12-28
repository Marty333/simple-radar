// The forecast opens like a window shade. Its heading matches the location bar and starts exactly
// over it, so the sky seems to stay put while the lower edge comes down with the finger.
const DURATION = 280;
const FADE_PX = 70; // the bar's own text turns into the heading's over this distance

/** Where everything is with the shade `pull` of the way down, from 0 to 1. Distances from the top of the screen. */
export function shadeAt(pull, { bar, height, header, footer }) {
  const edge = bar.bottom + (height - bar.bottom) * pull;
  const top = bar.top * (1 - pull);
  return {
    top, // of the heading
    edge, // of the shade
    footer: Math.max(edge - footer, top + header), // comes out from under the heading, then rides the edge
    opacity: Math.min(1, (edge - bar.bottom) / FADE_PX),
  };
}

export function createShade({ pane, page, header, footer, bar }) {
  let pull = 0;
  let sizes = null; // measured once per movement
  let frame = 0;

  function measure() {
    const { top, bottom } = bar.getBoundingClientRect();
    sizes = { bar: { top, bottom }, height: pane.clientHeight, header: header.offsetHeight, footer: footer.offsetHeight };
  }

  function place(value) {
    pull = Math.max(0, Math.min(1, value));
    const moving = pull > 0 && pull < 1;
    pane.classList.toggle('moving', moving);
    if (!moving) {
      for (const part of [pane, page, footer]) part.style.transform = '';
      pane.style.opacity = '';
      sizes = null;
      return;
    }
    if (!sizes) measure();
    const at = shadeAt(pull, sizes);
    const { height } = sizes;
    pane.style.transform = `translateY(${at.edge - height}px)`; // the pane clips what is below the edge
    page.style.transform = `translateY(${at.top - (at.edge - height)}px)`; // and the page stays still inside it
    footer.style.transform = `translateY(${at.footer - (at.top + height - sizes.footer)}px)`;
    pane.style.opacity = at.opacity;
  }

  return {
    /** Puts the lower edge `dy` px from where it rests, open or closed. */
    follow(dy, open) {
      cancelAnimationFrame(frame);
      if (!sizes) measure();
      place((open ? 1 : 0) + dy / (sizes.height - sizes.bar.bottom));
    },
    settle(open, animate = true) {
      cancelAnimationFrame(frame);
      const from = pull;
      const to = open ? 1 : 0;
      if (!animate || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return place(to);
      let last = performance.now();
      let elapsed = 0;
      const step = now => {
        // At least a little each time, or the end would flash first; and never a leap, even if a frame was slow to draw
        elapsed += Math.min(34, Math.max(8, now - last));
        last = now;
        const t = Math.min(1, elapsed / DURATION);
        place(t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 3));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      step(last);
    },
  };
}
