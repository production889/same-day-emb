import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ADMIN_SIGN_IN_PATH, currentUser } from "@/server/auth";

import { AdminShell } from "../admin-shell";
import { orderedNavItems } from "../nav-items";
import { ArrangeMenu } from "./arrange-menu";

export const metadata: Metadata = { title: "Arrange menu" };

/**
 * Anyone signed in can arrange their own sidebar. The page lists only the items their role gives them, and
 * the order changes nothing about what they may open: every page still checks who is asking.
 */
export default async function ArrangeMenuPage() {
  const user = await currentUser();
  if (user === null) return redirect(ADMIN_SIGN_IN_PATH);
  const { items, defaults } = await orderedNavItems(user, { counts: false });
  const label = (item: (typeof items)[number]) => ({ section: item.section, label: item.label });

  return (
    <AdminShell active={null}>
      <div className="mx-auto max-w-2xl px-5 py-12 md:px-8">
        <h1 className="display-type text-title">Arrange menu</h1>
        <p className="mt-2 text-slate">
          Put the menu in the order that suits you. Only your own menu changes; everyone else keeps theirs. Use Move up and
          Move down on each item, or go back to the default order.
        </p>
        <ArrangeMenu items={items.map(label)} defaults={defaults.map(label)} />
      </div>
    </AdminShell>
  );
}
