import { Button } from "@/components/ui/button";
import type { TagRow } from "@/server/team-notes";

import { timestamp } from "../format";
import { finishTagAction } from "./actions";

/** Who is tagged in a conversation, whether they have seen it, and a Done button for each. For the owner and front office. */
export function TagList({ phone, tags, me }: { phone: string; tags: TagRow[]; me: string }) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label="Tagged people" className="mt-4 flex flex-col divide-y divide-line rounded-xl border border-line px-4 text-sm">
      {tags.map((tag) => (
        <li key={`${tag.person}-${tag.tagged_at}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
          <p>
            <span className="font-semibold">{tag.person === me ? "You" : tag.name}</span>{" "}
            <span className="text-slate">
              {tag.done_at
                ? `done ${timestamp(tag.done_at)}${tag.done_by_name && tag.done_by_name !== tag.name ? ` by ${tag.done_by_name}` : ""}`
                : `tagged ${timestamp(tag.tagged_at)}${tag.person === me ? "" : tag.seen_at ? ` · seen ${timestamp(tag.seen_at)}` : " · not seen yet"}`}
            </span>
          </p>
          {tag.done_at ? null : (
            <form action={finishTagAction}>
              <input type="hidden" name="phone" value={phone} />
              <input type="hidden" name="person" value={tag.person} />
              <Button type="submit" size="md" variant="outline" aria-label={`Mark ${tag.person === me ? "your" : `${tag.name}'s`} tag done`}>
                Done
              </Button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}
