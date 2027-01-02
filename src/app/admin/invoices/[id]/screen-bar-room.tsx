"use client";

import { useLayoutEffect } from "react";

/**
 * Keeps `--screen-bar-h` on the page set to the height of the bar fixed at the bottom (`[data-screen-bar]`), so
 * the page can leave room for it: the space at the foot of the page and the preview's zoom buttons follow the
 * bar's real height, which changes with what it shows and with the screen's width. Set from script, because
 * the site's Content Security Policy allows no style attributes.
 */
export function ScreenBarRoom() {
  useLayoutEffect(() => {
    const bar = document.querySelector<HTMLElement>("[data-screen-bar]");
    const root = document.documentElement;
    if (!bar) return;
    const set = () => root.style.setProperty("--screen-bar-h", `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--screen-bar-h");
    };
  }, []);
  return null;
}
