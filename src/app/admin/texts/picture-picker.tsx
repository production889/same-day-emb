"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { MAX_TEXT_PICTURES, TARGET_PICTURE_BYTES } from "@/domain/text-pictures";

interface Picture {
  file: File;
  preview: string;
}

/** Redraws a picture as a JPEG small enough to text. Also drops location data stored in the photo. */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    for (const [maxPixels, quality] of [
      [1600, 0.85],
      [1600, 0.7],
      [1200, 0.7],
      [800, 0.6],
    ] as const) {
      const scale = Math.min(1, maxPixels / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is not available");
      // JPEG has no transparency, so start from white.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob !== null && blob.size <= TARGET_PICTURE_BYTES) return new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "picture"}.jpg`, { type: "image/jpeg" });
    }
    throw new Error("Picture is too detailed to text");
  } finally {
    bitmap.close();
  }
}

/**
 * Adds pictures to the form it sits in, as the field "pictures". The parent is told how many there are
 * and whether one is still being shrunk, so it can hold the Send button until they are ready.
 */
export function PicturePicker({ onChange }: { onChange: (state: { count: number; preparing: boolean }) => void }) {
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const previews = useRef(new Set<string>());

  // Keep the form's file field the same as the pictures on screen, also after React resets the form.
  useEffect(() => {
    const input = field.current;
    if (input === null) return;
    const fill = () => {
      const transfer = new DataTransfer();
      for (const picture of pictures) transfer.items.add(picture.file);
      input.files = transfer.files;
    };
    const refill = () => setTimeout(fill, 0);
    fill();
    const form = input.form;
    form?.addEventListener("reset", refill);
    return () => form?.removeEventListener("reset", refill);
  }, [pictures]);

  useEffect(() => onChange({ count: pictures.length, preparing }), [onChange, pictures.length, preparing]);

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  async function add(files: File[]) {
    const room = MAX_TEXT_PICTURES - pictures.length;
    setProblem(files.length > room ? `Up to ${MAX_TEXT_PICTURES} pictures in one text.` : null);
    setPreparing(true);
    const added: Picture[] = [];
    for (const file of files.slice(0, room)) {
      try {
        const small = await shrink(file);
        const preview = URL.createObjectURL(small);
        previews.current.add(preview);
        added.push({ file: small, preview });
      } catch {
        setProblem(`"${file.name}" couldn't be opened as a picture. Use a PNG or JPG.`);
      }
    }
    setPictures((current) => [...current, ...added]);
    setPreparing(false);
  }

  function remove(picture: Picture) {
    URL.revokeObjectURL(picture.preview);
    previews.current.delete(picture.preview);
    setProblem(null);
    setPictures((current) => current.filter((kept) => kept !== picture));
  }

  return (
    <div className="flex flex-col gap-2">
      <input ref={field} type="file" name="pictures" multiple hidden aria-hidden="true" tabIndex={-1} />
      <input
        ref={chooser}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        aria-label="Choose pictures"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) void add(files);
        }}
      />
      {pictures.length > 0 ? (
        <ul aria-label="Pictures to send" className="flex flex-wrap gap-3">
          {pictures.map((picture, index) => (
            <li key={picture.preview} className="flex flex-col items-center gap-1">
              {/* A local preview; next/image sets an inline style the CSP blocks. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={picture.preview} alt={`Picture ${index + 1}`} className="size-20 rounded-lg bg-white object-contain" />
              <button type="button" onClick={() => remove(picture)} aria-label={`Remove picture ${index + 1}`} className="text-xs font-semibold text-slate hover:text-foreground hover:underline">
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="md" variant="outline" disabled={preparing || pictures.length >= MAX_TEXT_PICTURES} onClick={() => chooser.current?.click()}>
          {preparing ? "Preparing…" : "Add pictures"}
        </Button>
        <span className="text-xs text-slate">PNG or JPG, up to {MAX_TEXT_PICTURES}.</span>
      </div>
      {problem ? (
        <p role="alert" className="text-sm font-semibold text-notice">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
