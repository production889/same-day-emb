"use client";

import { useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";

import { Input } from "@/components/ui/input";
import type { Address } from "@/domain/address";

import { addressForPlaceAction, suggestAddressesAction } from "./address-actions";

interface Suggestion {
  placeId: string;
  main: string;
  secondary: string;
}

const WAIT_MS = 250;

/**
 * The street box of the billing address. As staff type, it shows Google's matching US addresses; picking one
 * fills street, city, state and ZIP in the same form (and suite, when Google has one and the box is empty).
 * Without a Google key it is a plain text box.
 */
export function AddressLineInput({ defaultValue, className }: { defaultValue: string; className: string }) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);
  const session = useRef<string | null>(null);
  const off = useRef(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);

  const close = () => {
    setSuggestions([]);
    setActive(-1);
  };

  const lookUp = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    const typed = text.trim();
    if (off.current || typed.length < 3) {
      latest.current += 1;
      close();
      return;
    }
    timer.current = setTimeout(async () => {
      const request = ++latest.current;
      session.current ??= crypto.randomUUID();
      const answer = await suggestAddressesAction(typed, session.current).catch(() => null);
      if (request !== latest.current || answer === null) return;
      if (answer.off) off.current = true;
      setSuggestions(answer.suggestions);
      setActive(-1);
    }, WAIT_MS);
  };

  const pick = async (suggestion: Suggestion) => {
    latest.current += 1;
    close();
    const token = session.current ?? crypto.randomUUID();
    // The details request ends the session; the next typing starts a new one.
    session.current = null;
    const box = input.current;
    if (!box) return;
    box.value = suggestion.main;
    const address = await addressForPlaceAction(suggestion.placeId, token).catch(() => null);
    if (address) fill(box, address);
  };

  return (
    <div className="relative">
      <Input
        ref={input}
        name="addressLine1"
        maxLength={120}
        defaultValue={defaultValue}
        autoComplete="off"
        placeholder="Street address"
        className={className}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(event) => lookUp(event.currentTarget.value)}
        onBlur={close}
        onKeyDown={(event) => {
          if (suggestions.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => (index + 1) % suggestions.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            const chosen = suggestions[active];
            if (chosen) void pick(chosen);
          } else if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
        }}
      />
      {suggestions.length > 0 ? (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-line-strong bg-popover py-1 text-popover-foreground shadow-lg">
          {suggestions.map((suggestion, index) => (
            <li
              key={suggestion.placeId}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => void pick(suggestion)}
              className={`flex cursor-pointer items-start gap-2.5 px-3.5 py-2.5 ${index === active ? "bg-muted" : ""}`}
            >
              <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-slate" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-base text-foreground">{suggestion.main}</span>
                {suggestion.secondary ? <span className="truncate text-sm text-slate">{suggestion.secondary}</span> : null}
              </span>
            </li>
          ))}
          <li role="presentation" className="px-3.5 pt-1 pb-1.5 text-right text-xs text-slate">
            Powered by Google
          </li>
        </ul>
      ) : null}
    </div>
  );
}

/** Puts the picked address into the other address fields of the same form. */
function fill(box: HTMLInputElement, address: Address) {
  const form = box.form;
  if (address.line1) box.value = address.line1;
  if (!form) return;
  const set = (name: string, value: string | null, onlyIfEmpty = false) => {
    const field = form.elements.namedItem(name);
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
    if (value === null || (onlyIfEmpty && field.value.trim() !== "")) return;
    if (field instanceof HTMLSelectElement && ![...field.options].some((option) => option.value === value)) return;
    field.value = value;
  };
  set("addressLine2", address.line2, true);
  set("addressCity", address.city);
  set("addressState", address.state);
  set("addressZip", address.postalCode);
}
