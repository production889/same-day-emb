import { z } from "zod";

/**
 * The quote request form (/quote). Its fields copy the form the shop used in Shopify's form builder,
 * so customers see the same questions. A submission becomes a quote waiting for the owner; no price is
 * shown or set here.
 */

export const SERVICES = [
  { value: "embroidery", label: "Embroidery", decorationMethod: "embroidery" },
  { value: "t-shirt-printing", label: "T Shirt Printing", decorationMethod: null },
  { value: "custom-patches", label: "Custom Patches", decorationMethod: null },
  { value: "dtf-gang-sheets", label: "DTF Gang Sheets", decorationMethod: "dtf" },
] as const;

export type ServiceValue = (typeof SERVICES)[number]["value"];

/** At most this many files, and this many bytes in all, so the whole form stays under the site's 4 MB request limit. */
export const MAX_REQUEST_FILES = 5;
export const MAX_REQUEST_FILE_BYTES = 3_500_000;

const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => text(max).min(1);

const schema = z.object({
  firstName: required(60),
  lastName: required(60),
  email: z.email().max(200),
  phone: text(30).regex(/^\D*(\d\D*){10,15}$/),
  business: required(120),
  details: required(4000),
  service: z.union([z.enum(SERVICES.map((service) => service.value) as [ServiceValue, ...ServiceValue[]]), z.literal("")]),
  quantity: text(12).regex(/^\d{0,6}$/),
  providingItems: z.enum(["yes", "no", ""]),
});

export type QuoteRequestField = keyof z.infer<typeof schema>;

export interface QuoteRequest {
  name: string;
  email: string;
  phone: string;
  business: string;
  details: string;
  service: (typeof SERVICES)[number] | null;
  quantity: number | null;
  /** "customer-supplied" when they bring their own items, "we-supply" when the shop supplies them, null when not answered. */
  garmentSource: "customer-supplied" | "we-supply" | null;
}

const MESSAGES: Record<QuoteRequestField, string> = {
  firstName: "Please enter your first name.",
  lastName: "Please enter your last name.",
  email: "Please enter a valid email address.",
  phone: "Please enter a phone number we can reach you at.",
  business: "Please enter your business or organization name.",
  details: "Please tell us about your project.",
  service: "Please choose a service from the list.",
  quantity: "Please enter how many items as a number.",
  providingItems: "Please choose Yes or No.",
};

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** Checks the submitted fields. Returns the request, or a message for each field that needs fixing. */
export function parseQuoteRequest(form: FormData): { ok: true; request: QuoteRequest } | { ok: false; errors: Partial<Record<QuoteRequestField, string>> } {
  const parsed = schema.safeParse({
    firstName: field(form, "firstName"),
    lastName: field(form, "lastName"),
    email: field(form, "email").trim(),
    phone: field(form, "phone"),
    business: field(form, "business"),
    details: field(form, "details"),
    service: field(form, "service"),
    quantity: field(form, "quantity").trim(),
    providingItems: field(form, "providingItems"),
  });
  if (!parsed.success) {
    const errors: Partial<Record<QuoteRequestField, string>> = {};
    for (const issue of parsed.error.issues) {
      const name = issue.path[0] as QuoteRequestField;
      errors[name] = MESSAGES[name];
    }
    return { ok: false, errors };
  }
  const data = parsed.data;
  const quantity = data.quantity === "" ? null : Number(data.quantity);
  return {
    ok: true,
    request: {
      name: `${data.firstName} ${data.lastName}`,
      email: data.email.toLowerCase(),
      phone: data.phone,
      business: data.business,
      details: data.details,
      service: SERVICES.find((service) => service.value === data.service) ?? null,
      quantity: quantity === null || quantity === 0 ? null : quantity,
      garmentSource: data.providingItems === "yes" ? "customer-supplied" : data.providingItems === "no" ? "we-supply" : null,
    },
  };
}
