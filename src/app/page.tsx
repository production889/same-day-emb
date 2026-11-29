import type { Viewport } from "next";

import { Landing } from "@/components/home/landing";

export const viewport: Viewport = { themeColor: "#f5f4ef", colorScheme: "light" };

export default function HomePage() {
  return <Landing />;
}
