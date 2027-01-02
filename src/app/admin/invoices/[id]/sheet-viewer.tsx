"use client";

import { useRef, useState, type ReactNode } from "react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";

import { A4Sheet } from "@/components/invoice/a4-sheet";

const STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5];

/**
 * The invoice as one A4 page on grey, with zoom buttons and full screen, after Invoice Fly's invoice
 * screen. The page fills the width it has; the buttons zoom from there.
 */
export function SheetViewer({ children }: { children: ReactNode }) {
  const [step, setStep] = useState(STEPS.indexOf(1));
  const frame = useRef<HTMLDivElement>(null);

  const button = "flex size-10 items-center justify-center bg-charcoal text-slate hover:bg-raised hover:text-foreground disabled:opacity-40";
  return (
    <div ref={frame} className="relative bg-[#e8ebf3] py-4 fullscreen:overflow-auto fullscreen:p-8">
      {/* Zoomed in past the width it has, the page scrolls sideways here, as it does in full screen, instead of running off the right edge. */}
      <div className="mx-auto w-full overflow-x-auto px-2 sm:px-16">
        <A4Sheet zoom={STEPS[step]} fitScreen largest={1.5}>{children}</A4Sheet>
      </div>
      <div className="sticky bottom-[calc(var(--screen-bar-h,0px)+1rem)] ml-2 flex w-10 flex-col overflow-hidden rounded-lg shadow-md sm:ml-4">
        <button type="button" onClick={() => setStep((current) => Math.min(current + 1, STEPS.length - 1))} disabled={step === STEPS.length - 1} aria-label="Zoom in" className={button}>
          <ZoomIn className="size-5" aria-hidden />
        </button>
        <button type="button" onClick={() => setStep((current) => Math.max(current - 1, 0))} disabled={step === 0} aria-label="Zoom out" className={`${button} border-t border-line`}>
          <ZoomOut className="size-5" aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen())?.catch(() => {})}
        aria-label="Full screen"
        className="absolute top-4 right-2 flex size-9 items-center justify-center rounded-full bg-charcoal text-slate shadow-sm hover:text-foreground sm:right-4"
      >
        <Maximize2 className="size-4" aria-hidden />
      </button>
    </div>
  );
}
