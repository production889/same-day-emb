"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** A4 at the screen's 96 pixels per inch: 210 x 297 mm. */
export const A4_WIDTH = 794;
export const A4_HEIGHT = 1123;

/**
 * The invoice shown as one A4 page, the same page the PDF prints on. A short invoice keeps its size
 * with white space below; a long one is shrunk evenly until it fits. The page itself is scaled to the
 * width it has (up to `largest` times) and, with `fitScreen`, also to the height left on the screen
 * above any `[data-screen-bar]` fixed to the bottom, so the whole page shows at once. Then by `zoom`.
 * Sizes are set from script, because the site's Content Security Policy allows no style attributes.
 *
 * Both steps scale with `transform`, not CSS `zoom`. With `zoom`, Safari clipped the amounts on the right at
 * the small size the page takes on screen, while the larger expanded view was fine. The likely reason, not
 * confirmed (it was not reproduced outside Safari): Safari keeps text shrunk by `zoom` at a minimum size of
 * about 9px, so the text comes out too wide. A transform scales the finished page, text included, so no
 * minimum size for zoomed text can apply, whatever the cause was.
 */
export function A4Sheet({ children, zoom = 1, largest = 1.3, fitScreen = false }: { children: ReactNode; zoom?: number; largest?: number; fitScreen?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const fit = () => {
      const box = content.current;
      const sheet = page.current;
      const outer = frame.current;
      const room = holder.current;
      if (!box || !sheet || !outer || !room) return;
      // Shrink the invoice onto the page. Laying it out wider changes where lines wrap, so settle it in a few
      // passes. A transform leaves the layout height as it was, so scrollHeight is the unscaled height.
      let scale = 1;
      for (let pass = 0; pass < 4; pass += 1) {
        box.style.setProperty("width", `${A4_WIDTH / scale}px`);
        box.style.setProperty("transform", scale === 1 ? "none" : `scale(${scale})`);
        const height = box.scrollHeight;
        const next = Math.min(1, A4_HEIGHT / height);
        if (Math.abs(next - scale) < 0.005) break;
        scale = next;
      }
      // Then the whole page to the room it has: the width, and with fitScreen the screen's height too.
      const width = outer.clientWidth;
      let fitted = width > 0 ? Math.min(largest, width / A4_WIDTH) : 1;
      if (fitScreen) fitted = Math.min(fitted, heightRoom(outer) / A4_HEIGHT);
      const shown = fitted * zoom;
      // The page keeps its A4 layout and is scaled from its top left corner; the holder takes the scaled size,
      // so the page centres and the content below sits right under it.
      sheet.style.setProperty("transform", `scale(${shown})`);
      sheet.dataset.scale = String(shown);
      room.style.setProperty("width", `${A4_WIDTH * shown}px`);
      room.style.setProperty("height", `${A4_HEIGHT * shown}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (frame.current) observer.observe(frame.current);
    if (content.current) observer.observe(content.current);
    // The bar below can change height (what it shows, the screen's width); the page is fitted above it.
    const bar = fitScreen ? document.querySelector<HTMLElement>("[data-screen-bar]") : null;
    if (bar) observer.observe(bar);
    window.addEventListener("resize", fit);
    document.addEventListener("fullscreenchange", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      document.removeEventListener("fullscreenchange", fit);
    };
  }, [zoom, largest, fitScreen]);

  return (
    <div ref={frame} className="w-full">
      <div ref={holder} className="mx-auto">
        <div ref={page} data-a4-page="" className="h-[1123px] w-[794px] origin-top-left overflow-hidden bg-white shadow-md">
          {/* The page is the paper now, so the invoice's own shadow goes. */}
          <div ref={content} className="origin-top-left [&_[data-invoice-sheet]]:shadow-none">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The screen height the page may use: from where it starts to the bar fixed at the bottom (or the screen's foot in full screen). */
function heightRoom(frame: HTMLElement): number {
  const gap = 16;
  if (document.fullscreenElement) return Math.max(240, window.innerHeight - 2 * 32);
  const top = frame.getBoundingClientRect().top + window.scrollY;
  const bar = document.querySelector<HTMLElement>("[data-screen-bar]");
  const barHeight = bar && getComputedStyle(bar).position === "fixed" ? bar.getBoundingClientRect().height : 0;
  // Never below a readable minimum when banners above take most of the screen.
  return Math.max(240, window.innerHeight - top - barHeight - gap);
}
