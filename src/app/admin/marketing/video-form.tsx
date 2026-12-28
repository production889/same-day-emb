"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MAX_CAPTION, MAX_TITLE, PLATFORMS, STYLES, VIDEO_LABELS, VIDEO_STATUSES, type VideoDetails, type VideoStatus } from "@/domain/marketing";

import { saveVideoAction } from "./actions";

const fieldClass = "h-11 rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-semibold";

/** Tick boxes for the usual choices, plus any other this video already has. */
function Choices({ legend, name, options, chosen, onChange }: { legend: string; name: string; options: readonly string[]; chosen: string[]; onChange: (chosen: string[]) => void }) {
  const [offered] = useState(() => [...new Set([...options, ...chosen])]);
  return (
    <fieldset>
      <legend className="text-sm font-semibold">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
        {offered.map((option) => (
          <label key={option} className="flex min-h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={name}
              value={option}
              checked={chosen.includes(option)}
              onChange={(event) => onChange(event.target.checked ? [...chosen, option] : chosen.filter((item) => item !== option))}
              className="size-4 accent-lime"
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Adds a video, or edits the one with this id. What was typed stays when something needs fixing. */
export function VideoForm({ id, video, today, names }: { id: string | null; video: VideoDetails; today: string; names: string[] }) {
  const [state, action, saving] = useActionState(saveVideoAction, { error: null });
  const [values, setValues] = useState({ ...video, link: video.link ?? "", month: video.month ?? "", postedOn: video.postedOn ?? "", due: video.due ?? "", assignedTo: video.assignedTo ?? "", people: video.people.join(", "), caption: video.caption ?? "", onScreen: video.onScreen ?? "" });
  const set = (field: "title" | "link" | "month" | "postedOn" | "assignedTo" | "people" | "caption" | "onScreen") => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [field]: event.target.value }));
  // Marking it posted fills in today, and taking that back clears the date. Either can be changed.
  const setStatus = (status: VideoStatus) => setValues((current) => ({ ...current, status, postedOn: status !== "posted" ? "" : current.status === "posted" ? current.postedOn : today }));

  // The planned month follows the due date, so the video shows under the month it is due. It can still be changed.
  const setDue = (due: string) => setValues((current) => ({ ...current, due, month: due === "" ? current.month : due.slice(0, 7) }));

  return (
    <form action={action} className="mt-6 flex flex-col gap-5">
      {id ? <input type="hidden" name="id" value={id} /> : null}
      <label className={labelClass}>
        Video
        <Input name="title" required maxLength={MAX_TITLE} value={values.title} onChange={set("title")} autoComplete="off" className={fieldClass} />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={labelClass}>
          Status
          <select name="status" value={values.status} onChange={(event) => setStatus(event.target.value as VideoStatus)} className={fieldClass}>
            {VIDEO_STATUSES.map((status) => (
              <option key={status} value={status}>
                {VIDEO_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Assigned to
          <Input name="assignedTo" list="assignable" maxLength={60} value={values.assignedTo} onChange={set("assignedTo")} autoComplete="off" className={fieldClass} />
          <datalist id="assignable">
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label className={labelClass}>
          Due date
          <Input name="due" type="date" value={values.due} onChange={(event) => setDue(event.target.value)} className={fieldClass} />
        </label>
        <label className={labelClass}>
          Planned month
          <Input name="month" type="month" placeholder="2027-01" value={values.month} onChange={set("month")} className={fieldClass} />
        </label>
        {values.status === "posted" ? (
          <label className={labelClass}>
            Date posted
            <Input name="postedOn" type="date" value={values.postedOn} onChange={set("postedOn")} className={fieldClass} />
          </label>
        ) : null}
      </div>
      <label className={labelClass}>
        Video link
        <Input name="link" type="url" maxLength={1000} placeholder="https://" value={values.link} onChange={set("link")} autoComplete="off" className={fieldClass} />
      </label>
      <label className={labelClass}>
        Who is in it
        <Input name="people" maxLength={300} placeholder="JR, Juliet" value={values.people} onChange={set("people")} autoComplete="off" className={fieldClass} />
        <span className="font-normal text-slate">Separate names with commas.</span>
      </label>
      <Choices legend="Style" name="styles" options={STYLES} chosen={values.styles} onChange={(styles) => setValues((current) => ({ ...current, styles }))} />
      <Choices legend="Platforms" name="platforms" options={PLATFORMS} chosen={values.platforms} onChange={(platforms) => setValues((current) => ({ ...current, platforms }))} />
      <label className={labelClass}>
        Bottom caption
        <Textarea name="caption" maxLength={MAX_CAPTION} value={values.caption} onChange={set("caption")} className="min-h-24 border-line-strong bg-raised/60 px-3.5 font-normal text-foreground" />
      </label>
      <label className={labelClass}>
        On-screen caption
        <Textarea name="onScreen" maxLength={MAX_CAPTION} value={values.onScreen} onChange={set("onScreen")} className="min-h-24 border-line-strong bg-raised/60 px-3.5 font-normal text-foreground" />
      </label>
      {state.error && !saving ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="md" className="self-start" disabled={saving}>
        {saving ? "Saving…" : id ? "Save" : "Add video"}
      </Button>
    </form>
  );
}
