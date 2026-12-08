"use client";

import { useEffect } from "react";

/** Sends the browser back to the app. A script navigation, because the site's form rules stop a redirect off-site. */
export function Go({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return null;
}
