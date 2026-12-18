/** Links from a customer's profile to where else the shop talks with them. */

const PLAIN_EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

/** Gmail, in the shop's mailbox, searching for everything to and from this customer. Null without a usable email. */
export function gmailSearchUrl(customerEmail: string | null, mailbox: string): string | null {
  const email = (customerEmail ?? "").trim().toLowerCase();
  if (!PLAIN_EMAIL.test(email)) return null;
  return `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(mailbox)}#search/${encodeURIComponent(`from:${email} OR to:${email}`)}`;
}

/** "@Riley.Hats", "instagram.com/riley.hats/?hl=en" or "riley.hats" to "riley.hats". Null when it isn't a username. */
export function instagramUsername(typed: string): string | null {
  const name = typed
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@/, "")
    .toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(name) ? name : null;
}

export const instagramUrl = (username: string) => `https://www.instagram.com/${username}/`;

export interface CustomerChoice {
  id: string;
  name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
}

/** The customers whose name, company, email or phone contains every word staff typed. */
export function matchCustomers(customers: CustomerChoice[], typed: string, limit = 6): CustomerChoice[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return customers
    .filter((customer) => {
      const label = [customer.name, customer.company, customer.email, customer.phone].filter(Boolean).join(" ").toLowerCase();
      return words.every((word) => label.includes(word));
    })
    .slice(0, limit);
}
