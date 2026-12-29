"use server";

import { z } from "zod";

import type { Address } from "@/domain/address";
import { requireAdmin } from "@/server/auth";
import { addressForPlace, isPlacesConfigured, suggestAddresses, type AddressSuggestion } from "@/server/places";

const token = z.uuid();

/** Suggestions for the billing address box. `off` tells the box to stop asking: no Google key is set. */
export async function suggestAddressesAction(input: unknown, sessionToken: unknown): Promise<{ off: boolean; suggestions: AddressSuggestion[] }> {
  await requireAdmin();
  if (!isPlacesConfigured()) return { off: true, suggestions: [] };
  const typed = typeof input === "string" ? input.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const session = token.safeParse(sessionToken);
  if (typed.length < 3 || !session.success) return { off: false, suggestions: [] };
  return { off: false, suggestions: await suggestAddresses(typed, session.data) };
}

/** The picked suggestion's address, split into fields. */
export async function addressForPlaceAction(placeId: unknown, sessionToken: unknown): Promise<Address | null> {
  await requireAdmin();
  const id = typeof placeId === "string" && /^[\w-]{1,300}$/.test(placeId) ? placeId : null;
  const session = token.safeParse(sessionToken);
  if (id === null || !session.success) return null;
  return addressForPlace(id, session.data);
}
