import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { DisconnectButton } from "./disconnect-button";

const status = vi.hoisted(() => ({ pending: false }));
vi.mock("react-dom", async (original) => ({ ...(await original<typeof import("react-dom")>()), useFormStatus: () => status }));

it("can't be pressed again while it is disconnecting", () => {
  const button = () => renderToStaticMarkup(createElement(DisconnectButton, { action: async () => {} })).match(/<button[^>]*>.*?<\/button>/)?.[0];
  expect(button()).toContain("Disconnect<");
  expect(button()).not.toContain('disabled=""');
  status.pending = true;
  expect(button()).toContain("Disconnecting…");
  expect(button()).toContain('disabled=""');
});
