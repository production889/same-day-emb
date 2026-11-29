"use client";

import { FlaskConical } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import type { IntakeResult } from "@/domain/intake-agent";
import type { ArtworkStatus, DecorationMethod, ProjectBrief, ServiceType } from "@/domain/project";

import { formatDeadline } from "../deadline";

const SERVICE_LABELS: Record<ServiceType, string> = {
  embroidery: "Embroidery",
  "dtf-printing": "DTF printing",
  "custom-apparel": "Custom apparel",
  "event-merchandise": "Event merchandise",
  "corporate-uniforms": "Corporate uniforms",
  "specialty-decoration": "Specialty decoration",
};

const METHOD_LABELS: Record<DecorationMethod, string> = {
  embroidery: "Embroidery",
  dtf: "DTF print",
};

const ARTWORK_LABELS: Record<ArtworkStatus, string> = {
  attached: "Files selected (not uploaded in this demo)",
  "customer-has-artwork": "You have artwork ready",
  "needs-design-help": "Needs design help",
  "provide-later": "You'll send it later",
};

interface BriefRow {
  label: string;
  value: string | null;
  essential: boolean;
}

function toRows(brief: ProjectBrief): BriefRow[] {
  return [
    { label: "Service", value: brief.serviceType ? SERVICE_LABELS[brief.serviceType] : null, essential: false },
    { label: "Product", value: brief.product, essential: true },
    {
      label: "Quantity",
      value: brief.quantity === null ? null : brief.quantity.toLocaleString("en-US"),
      essential: true,
    },
    {
      label: "Decoration",
      value: brief.decorationMethod ? METHOD_LABELS[brief.decorationMethod] : null,
      essential: true,
    },
    { label: "Placement", value: brief.placement, essential: false },
    { label: "Artwork", value: brief.artwork ? ARTWORK_LABELS[brief.artwork] : null, essential: true },
    {
      label: "Requested for",
      value: brief.requestedDate ? formatDeadline(brief.requestedDate, brief.requestedTimeOfDay) : null,
      essential: true,
    },
    { label: "Going to", value: brief.destinationZip ? `ZIP ${brief.destinationZip}` : null, essential: true },
    { label: "Budget", value: brief.budgetNote, essential: false },
  ];
}

interface DemoBriefProps {
  result: IntakeResult;
  onEdit: () => void;
  onReset: () => void;
}

export function DemoBrief({ result, onEdit, onReset }: DemoBriefProps) {
  const regionRef = useRef<HTMLDivElement>(null);
  const { brief, questions } = result;

  // Move keyboard and screen-reader focus to the new content.
  useEffect(() => {
    const region = regionRef.current;
    if (!region) return;
    region.focus({ preventScroll: true });
    region.scrollIntoView({ block: "start" });
  }, []);

  return (
    <div
      ref={regionRef}
      tabIndex={-1}
      role="region"
      aria-label="Demo project brief"
      className="animate-rise scroll-mt-24 p-5 outline-none sm:p-8"
    >
      <div className="flex items-start gap-3 rounded-xl border border-notice/40 bg-notice/8 p-4">
        <FlaskConical aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-notice" />
        <div className="text-sm leading-relaxed">
          <p className="font-semibold text-notice">Demo preview. Nothing was submitted.</p>
          <p className="mt-1 text-foreground/85">
            This brief was put together by simple keyword matching in your browser, not an AI model. Nobody
            has reviewed it, and no price, production capacity, or delivery date has been checked.
          </p>
        </div>
      </div>

      <h2 className="display-type mt-8 text-2xl sm:text-3xl">
        Here&apos;s what we picked up
      </h2>
      <p className="mt-3 max-w-2xl border-l-2 border-line-strong pl-4 text-slate">
        <span className="sr-only">Your description: </span>
        {brief.description}
      </p>

      <dl className="mt-8 grid gap-x-10 sm:grid-cols-2">
        {toRows(brief).map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-6 border-t border-line py-3.5">
            <dt className="shrink-0 text-sm text-slate">{row.label}</dt>
            <dd className="text-right font-medium">
              {row.value ?? (
                <span className={row.essential ? "text-notice" : "font-normal text-slate"}>
                  {row.essential ? "Still needed" : "Not mentioned"}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>

      {questions.length > 0 ? (
        <div className="mt-8">
          <h3 className="font-semibold">Questions we&apos;d ask next, one at a time</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate marker:font-semibold marker:text-lime">
            {questions.map((question) => (
              <li key={question.field} className="pl-1">
                {question.prompt}
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="mt-8 text-slate">
          That covers the basics a reviewer needs to start looking at your request.
        </p>
      )}

      <p className="mt-8 rounded-lg bg-raised/70 px-4 py-3 text-sm leading-relaxed text-slate">
        <span className="font-semibold text-foreground">Status: preview only, not in review.</span> In the
        live service, the next step is to confirm these details and ask a person to review your request.
        That step is not part of this prototype yet.
      </p>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Button type="button" size="xl" onClick={onEdit}>
          Edit request
        </Button>
        <Button type="button" size="xl" variant="outline" onClick={onReset}>
          Start over
        </Button>
      </div>
    </div>
  );
}
