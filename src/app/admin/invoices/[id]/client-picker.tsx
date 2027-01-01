"use client";

import { useMemo, useRef, useState } from "react";
import { CircleUserRound, Plus, Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import type { Address } from "@/domain/address";

import { AddressFields } from "../../address-fields";
import { flyButtonClass } from "./fly";

export interface ClientOption {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
}

interface Typed {
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  address: Address;
}

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";
const AVATAR_COLORS = ["bg-emerald-600", "bg-slate-600", "bg-sky-700", "bg-amber-500", "bg-rose-600", "bg-teal-600", "bg-orange-700", "bg-indigo-600"];
const NO_ADDRESS: Address = {
  line1: null,
  line2: null,
  city: null,
  state: null,
  postalCode: null,
};

const label = (client: Pick<ClientOption, "name" | "company" | "email" | "phone">) => client.name || client.company || client.email || client.phone || "Unnamed customer";

function initials(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]?.[0] ?? "";
  const second = words.length > 1 ? (words[1]?.[0] ?? "") : (words[0]?.[1] ?? "");
  return `${first}${second}`.toUpperCase();
}

function avatarColor(key: string): string {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? "bg-slate-600";
}

function Avatar({ text, colorKey, large = false }: { text: string; colorKey: string; large?: boolean }) {
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${avatarColor(colorKey)} ${large ? "size-12 text-base" : "size-11 text-sm"}`}>
      {initials(text)}
    </span>
  );
}

/**
 * The Client card. "Add client" opens a searchable list of customers; picking one sends their id, and the
 * server then uses that customer's own details. "Add New Client" shows the fields to type a new one.
 */
export function ClientPicker({ customers, savedId, typed }: { customers: ClientOption[]; savedId: string | null; typed: Typed }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string>(savedId ?? "");
  const [query, setQuery] = useState("");
  const hasTyped = Boolean(typed.name || typed.company || typed.email || typed.phone);
  // Typing fields show for a new client, or when the saved customer is being edited.
  const [editing, setEditing] = useState(savedId === null && hasTyped);
  const [blank, setBlank] = useState(false);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return customers;
    return customers.filter((client) => {
      const haystack = [client.name, client.company, client.email, client.phone].filter(Boolean).join(" ").toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [customers, query]);

  const open = () => {
    setQuery("");
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();

  const choose = (id: string) => {
    setPicked(id);
    setEditing(false);
    setBlank(false);
    close();
  };

  const addNew = () => {
    setPicked(savedId === null ? "" : "new");
    setBlank(true);
    setEditing(true);
    close();
  };

  const chosen = customers.find((client) => client.id === picked) ?? null;
  // The saved customer is no longer in the list's first 2000; show what the invoice holds.
  const current: Pick<ClientOption, "name" | "company" | "email" | "phone"> | null = picked !== "" && picked !== "new" ? (chosen ?? (picked === savedId ? typed : null)) : null;
  // The fields are sent whenever the server reads them: a new client, or the saved customer (it saves
  // them onto that customer, so they must hold the customer's details even while hidden).
  const sendsFields = picked === "" || picked === "new" || picked === savedId;
  const showFields = editing && sendsFields;
  const defaults: Typed = blank
    ? {
        name: null,
        company: null,
        email: null,
        phone: null,
        address: NO_ADDRESS,
      }
    : typed;

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name="customerId" value={picked} />

      {current ? (
        <div className="flex items-center gap-3">
          <Avatar text={label(current)} colorKey={picked} large />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{label(current)}</p>
            <p className="truncate text-sm text-slate">{[current.name ? current.company : null, current.email, current.phone].filter(Boolean).join(" · ") || "No contact details"}</p>
          </div>
          <div className="flex shrink-0 gap-3 text-sm font-semibold text-lime">
            {picked === savedId && !editing ? (
              <button type="button" onClick={() => setEditing(true)} className="hover:underline">
                Edit
              </button>
            ) : null}
            <button type="button" onClick={open} className="hover:underline">
              Change
            </button>
          </div>
        </div>
      ) : !showFields ? (
        <button type="button" onClick={open} className={flyButtonClass}>
          <CircleUserRound className="size-5" aria-hidden />
          Add client
        </button>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">New client</p>
          <button type="button" onClick={open} className="text-sm font-semibold text-lime hover:underline">
            Pick an existing client
          </button>
        </div>
      )}

      {sendsFields ? (
        <div key={blank ? "blank" : "typed"} className={showFields ? "flex flex-col gap-3 border-t border-line pt-3" : "hidden"}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              Name
              <Input name="customerName" maxLength={80} defaultValue={defaults.name ?? ""} autoComplete="off" className={fieldClass} />
            </label>
            <label className={labelClass}>
              Company (optional)
              <Input name="customerCompany" maxLength={80} defaultValue={defaults.company ?? ""} autoComplete="off" className={fieldClass} />
            </label>
            <label className={labelClass}>
              Email
              <Input name="customerEmail" type="email" maxLength={120} defaultValue={defaults.email ?? ""} autoComplete="off" className={fieldClass} />
            </label>
            <label className={labelClass}>
              Phone (optional)
              <Input name="customerPhone" maxLength={30} defaultValue={defaults.phone ?? ""} autoComplete="off" className={fieldClass} />
            </label>
          </div>
          <AddressFields address={defaults.address} />
          {picked === savedId && savedId !== null ? <p className="text-sm text-slate">Saving updates this customer&apos;s details.</p> : null}
        </div>
      ) : null}

      <dialog
        ref={dialog}
        aria-labelledby="clients-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className="m-auto h-[min(52rem,calc(100dvh-2rem))] w-[min(56rem,calc(100%-2rem))] max-w-none overflow-hidden rounded-2xl bg-charcoal p-0 text-foreground shadow-2xl backdrop:bg-slate-900/55"
      >
        <div className="flex h-full flex-col">
          <div className="relative flex items-center justify-center px-5 pt-5 pb-3">
            <button type="button" onClick={close} aria-label="Close" className="absolute left-4 rounded-full p-1.5 hover:bg-raised">
              <X className="size-6" aria-hidden />
            </button>
            <h2 id="clients-title" className="text-lg font-medium">
              Clients
            </h2>
          </div>
          <div className="px-5 pb-2">
            <label className="flex h-12 items-center gap-2 rounded-xl bg-raised px-3 text-slate">
              <Search className="size-5 shrink-0" aria-hidden />
              <span className="sr-only">Search clients</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search"
                autoComplete="off"
                className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-slate"
              />
            </label>
          </div>
          <ul className="flex-1 overflow-y-auto px-3 pb-24">
            {matches.map((client) => (
              <li key={client.id}>
                <button type="button" onClick={() => choose(client.id)} className="flex w-full items-center gap-4 rounded-xl px-2 py-2.5 text-left hover:bg-raised">
                  <Avatar text={label(client)} colorKey={client.id} />
                  <span className="min-w-0">
                    <span className="block truncate text-base">{label(client)}</span>
                    {client.name && (client.company || client.email) ? <span className="block truncate text-sm text-slate">{client.company ?? client.email}</span> : null}
                  </span>
                </button>
              </li>
            ))}
            {matches.length === 0 ? <li className="px-2 py-6 text-center text-slate">{customers.length === 0 ? "No clients yet." : "No client matches that."}</li> : null}
          </ul>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-end p-5">
            <button type="button" onClick={addNew} className="pointer-events-auto inline-flex h-12 items-center gap-2 rounded-full bg-lime px-6 font-semibold text-white shadow-lg hover:bg-lime-deep">
              <Plus className="size-5" aria-hidden />
              Add New Client
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
