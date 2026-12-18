/** Someone staff can start a text to. `phone` is in +1 form. */
export interface TextContact {
  phone: string;
  name: string | null;
  company: string | null;
  optedOut: boolean;
}

/** The customers whose name, company or number contains what staff typed, in the order given. */
export function matchContacts(contacts: TextContact[], typed: string, limit = 6): TextContact[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const digits = /\p{L}/u.test(typed) ? "" : typed.replace(/\D/g, "");
  return contacts
    .filter((contact) => {
      const label = `${contact.name ?? ""} ${contact.company ?? ""}`.toLowerCase();
      return words.every((word) => label.includes(word)) || (digits.length >= 3 && contact.phone.includes(digits));
    })
    .slice(0, limit);
}
