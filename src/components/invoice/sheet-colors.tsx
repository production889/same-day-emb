"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Puts an invoice sheet's colors on the sheet from script. The <style> element the server sends carries
 * the nonce of the request that drew the page, and the browser only accepts the nonce of the page load it
 * started with: after moving between pages without a reload, that <style> is blocked and the sheet showed
 * the default lime until a refresh. Setting the variables through the DOM is allowed by the policy.
 */
export function SheetColors({ variables }: { variables: Record<string, string> }) {
  const marker = useRef<HTMLSpanElement>(null);
  const key = JSON.stringify(variables);
  useLayoutEffect(() => {
    const sheet = marker.current?.closest<HTMLElement>("[data-invoice-sheet]");
    if (!sheet) return;
    for (const [name, value] of Object.entries(JSON.parse(key) as Record<string, string>)) sheet.style.setProperty(name, value);
  }, [key]);
  return <span ref={marker} hidden />;
}
