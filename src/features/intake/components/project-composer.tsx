"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useForm, useWatch, type Resolver } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { descriptionPlaceholder, examplePrompts } from "@/config/site";
import type { IntakeInput, IntakeResult } from "@/domain/intake-agent";
import { TIME_OF_DAY } from "@/domain/project";

import type { ArtworkFileMeta } from "../artwork-policy";
import {
  DEADLINE_PRESETS,
  DEADLINE_PRESET_LABELS,
  MAX_DEADLINE_DAYS_AHEAD,
  TIME_OF_DAY_LABELS,
  addDays,
  resolveDeadlineDate,
  toIsoDate,
} from "../deadline";
import { interpretWithMockParser } from "../mock-parser";
import { DESCRIPTION_MAX, createProjectRequestSchema, type ProjectRequestValues } from "../schema";
import { ArtworkPicker } from "./artwork-picker";
import { DemoBrief } from "./demo-brief";
import { FieldError } from "./field-error";

type Phase = "editing" | "reading" | "result";

/** Long enough to show the loading state; the mock parser itself is instant. */
const DEMO_READING_MS = 900;

const DEFAULT_VALUES: ProjectRequestValues = {
  description: "",
  deadlinePreset: "",
  deadlineDate: "",
  timeOfDay: "end-of-day",
  zip: "",
  artworkLater: false,
};

// The schema depends on "today", so build it at validation time. A tab left
// open overnight still validates against the right date.
const resolver: Resolver<ProjectRequestValues> = (values, context, options) =>
  zodResolver(createProjectRequestSchema(new Date()))(values, context, options);

const controlClass =
  "h-12 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base md:text-base dark:bg-raised/60";
const labelClass = "block text-sm font-semibold text-foreground";

export function ProjectComposer() {
  const [phase, setPhase] = useState<Phase>("editing");
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [artwork, setArtwork] = useState<ArtworkFileMeta[]>([]);
  const [dateBounds, setDateBounds] = useState<{ min: string; max: string } | null>(null);
  const [pending, setPending] = useState<IntakeInput | null>(null);
  const ids = useId();
  const id = (name: string) => `${ids}-${name}`;

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    reset,
    control,
    formState: { errors, isSubmitted },
  } = useForm<ProjectRequestValues>({ resolver, defaultValues: DEFAULT_VALUES });

  const description = useWatch({ control, name: "description" });
  const deadlinePreset = useWatch({ control, name: "deadlinePreset" });
  const isReading = phase === "reading";

  // Demo "reading" step: a short, cancellable delay, then the mock parser.
  useEffect(() => {
    if (pending === null) return;
    const timeout = window.setTimeout(() => {
      setResult(interpretWithMockParser(pending));
      setPending(null);
      setPhase("result");
    }, DEMO_READING_MS);
    return () => window.clearTimeout(timeout);
  }, [pending]);

  function onValid(values: ProjectRequestValues) {
    if (values.deadlinePreset === "") return; // unreachable: the schema rejects it
    setPhase("reading");
    setPending({
      description: values.description,
      requestedDate: resolveDeadlineDate(values.deadlinePreset, values.deadlineDate, new Date()),
      requestedTimeOfDay: values.timeOfDay,
      destinationZip: values.zip,
      artworkFileCount: artwork.length,
      artworkProvidedLater: values.artworkLater,
    });
  }

  function fillExample(prompt: string) {
    setValue("description", prompt, { shouldDirty: true, shouldValidate: isSubmitted });
    setFocus("description");
  }

  function editRequest() {
    setPhase("editing");
    // Wait for the form to be visible again before focusing it.
    window.requestAnimationFrame(() => setFocus("description"));
  }

  function startOver() {
    reset(DEFAULT_VALUES);
    setArtwork([]);
    setResult(null);
    editRequest();
  }

  function handleArtworkChange(files: ArtworkFileMeta[]) {
    setArtwork(files);
    if (files.length > 0) setValue("artworkLater", false);
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-charcoal shadow-2xl shadow-black/50">
      {phase === "result" && result ? (
        <DemoBrief result={result} onEdit={editRequest} onReset={startOver} />
      ) : null}

      <form noValidate hidden={phase === "result"} onSubmit={handleSubmit(onValid)} aria-busy={isReading}>
        <fieldset disabled={isReading} className="min-w-0 disabled:opacity-70">
          <legend className="sr-only">Start a project</legend>

          <div className="p-5 pb-6 sm:p-8">
            <div className="flex items-baseline justify-between gap-4">
              <label htmlFor={id("description")} className={labelClass}>
                Describe your project
              </label>
              <span className="text-sm text-slate tabular-nums" aria-hidden="true">
                {description.length} / {DESCRIPTION_MAX}
              </span>
            </div>
            <div className="mt-3 rounded-xl border border-line-strong bg-ink/50 transition-colors focus-within:border-lime focus-within:ring-2 focus-within:ring-lime/35">
              <textarea
                id={id("description")}
                rows={3}
                maxLength={DESCRIPTION_MAX + 200}
                placeholder={descriptionPlaceholder}
                aria-invalid={errors.description ? true : undefined}
                aria-describedby={id("description-error")}
                className="block min-h-32 w-full resize-y bg-transparent px-4 py-4 text-lg leading-snug outline-none sm:px-5 sm:text-xl"
                {...register("description")}
              />
            </div>
            <FieldError id={id("description-error")} message={errors.description?.message} />

            <div role="group" aria-label="Example projects" className="mt-4 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-sm text-slate">Try an example</span>
              {examplePrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => fillExample(prompt)}
                  className="h-9 rounded-full border border-line-strong px-3.5 text-sm font-medium text-foreground transition-colors hover:border-lime hover:text-lime"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-x-8 gap-y-7 border-t border-line p-5 sm:p-8 lg:grid-cols-[1.35fr_0.8fr_1.1fr]">
            <fieldset className="min-w-0">
              <legend className={labelClass}>When do you need it?</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {DEADLINE_PRESETS.map((preset) => (
                  <label key={preset} className="relative">
                    <input
                      type="radio"
                      value={preset}
                      className="peer sr-only"
                      aria-describedby={id("deadline-error")}
                      {...register("deadlinePreset", {
                        onChange: () => {
                          const today = new Date();
                          setDateBounds({
                            min: toIsoDate(today),
                            max: toIsoDate(addDays(today, MAX_DEADLINE_DAYS_AHEAD)),
                          });
                        },
                      })}
                    />
                    <span className="flex h-12 cursor-pointer items-center rounded-lg border border-line-strong bg-raised/60 px-4 text-sm font-semibold transition-colors peer-checked:border-lime peer-checked:bg-lime peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-lime hover:border-lime">
                      {DEADLINE_PRESET_LABELS[preset]}
                    </span>
                  </label>
                ))}
              </div>
              <FieldError id={id("deadline-error")} message={errors.deadlinePreset?.message} />

              <div className="mt-3 flex flex-wrap gap-3">
                {deadlinePreset === "custom" ? (
                  <div className="min-w-40 flex-1">
                    <label htmlFor={id("date")} className="block text-sm text-slate">
                      Date
                    </label>
                    <Input
                      id={id("date")}
                      type="date"
                      min={dateBounds?.min}
                      max={dateBounds?.max}
                      aria-invalid={errors.deadlineDate ? true : undefined}
                      aria-describedby={id("date-error")}
                      className={`${controlClass} mt-1.5`}
                      {...register("deadlineDate")}
                    />
                    <FieldError id={id("date-error")} message={errors.deadlineDate?.message} />
                  </div>
                ) : null}
                <div className="min-w-40 flex-1">
                  <label htmlFor={id("time")} className="block text-sm text-slate">
                    Time of day
                  </label>
                  <select
                    id={id("time")}
                    className="mt-1.5 h-12 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-base"
                    {...register("timeOfDay")}
                  >
                    {TIME_OF_DAY.map((value) => (
                      <option key={value} value={value}>
                        {TIME_OF_DAY_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </fieldset>

            <div>
              <label htmlFor={id("zip")} className={labelClass}>
                Delivery ZIP code
              </label>
              <Input
                id={id("zip")}
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={10}
                placeholder="90012"
                aria-invalid={errors.zip ? true : undefined}
                aria-describedby={id("zip-error")}
                className={`${controlClass} mt-3`}
                {...register("zip")}
              />
              <FieldError id={id("zip-error")} message={errors.zip?.message} />
            </div>

            <div role="group" aria-labelledby={id("artwork-label")}>
              <p id={id("artwork-label")} className={labelClass}>
                Artwork <span className="font-normal text-slate">(optional)</span>
              </p>
              <div className="mt-3">
                <ArtworkPicker files={artwork} onFilesChange={handleArtworkChange} disabled={isReading} />
              </div>
              <label className="mt-3 flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  disabled={artwork.length > 0}
                  className="size-4.5 shrink-0 accent-(--sde-lime)"
                  {...register("artworkLater")}
                />
                <span className={artwork.length > 0 ? "text-slate" : undefined}>I&apos;ll send artwork later</span>
              </label>
            </div>
          </div>
        </fieldset>

        <div className="flex flex-col gap-4 border-t border-line bg-ink/40 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p className="max-w-md text-sm leading-relaxed text-slate" aria-live="polite">
            {isReading
              ? "Reading your description. This is a demonstration, so nothing is being sent."
              : "Prototype demo. Nothing you enter is sent or stored, and files stay on your device."}
          </p>
          <Button type="submit" size="xl" disabled={isReading} className="w-full shrink-0 sm:w-auto">
            {isReading ? (
              <>
                <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />
                Reading your project…
              </>
            ) : (
              "Find My Fastest Production Option"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
