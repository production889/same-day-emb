import { AtSign, Mail } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { gmailSearchUrl, instagramUrl } from "@/domain/customer-profile";

/** Buttons that open the shop's other conversations with a customer, each in a new tab. */
export function CustomerLinks({ email, instagram, mailbox }: { email: string | null; instagram: string | null; mailbox: string }) {
  const gmail = gmailSearchUrl(email, mailbox);
  return (
    <>
      {gmail ? (
        <a href={gmail} target="_blank" rel="noreferrer" title={`Emails with ${email} in ${mailbox}`} className={buttonVariants({ size: "md", variant: "outline" })}>
          <Mail aria-hidden="true" /> Open Gmail
        </a>
      ) : null}
      {instagram ? (
        <a href={instagramUrl(instagram)} target="_blank" rel="noreferrer" title={`@${instagram}`} className={buttonVariants({ size: "md", variant: "outline" })}>
          <AtSign aria-hidden="true" /> Open Instagram
        </a>
      ) : null}
    </>
  );
}
