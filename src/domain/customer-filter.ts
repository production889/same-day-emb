/**
 * Whether a customer matches a typed filter: every word must appear in their name, company, email or phone.
 * A word of three or more digits also matches the phone however it is punctuated ("909 555" finds "(909) 555-0142").
 */
export function matchesCustomer(customer: { name: string | null; company: string | null; email: string | null; phone: string | null }, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [customer.name, customer.company, customer.email, customer.phone].filter(Boolean).join(" ").toLowerCase();
  const phoneDigits = (customer.phone ?? "").replace(/\D/g, "");
  return words.every((word) => {
    if (text.includes(word)) return true;
    const digits = word.replace(/\D/g, "");
    return digits.length >= 3 && digits === word.replace(/[()\-.+]/g, "") && phoneDigits.includes(digits);
  });
}
