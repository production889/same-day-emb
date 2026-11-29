"use client";

import { FileText, Upload, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import {
  ARTWORK_ACCEPT_ATTRIBUTE,
  ARTWORK_POLICY,
  ARTWORK_POLICY_SUMMARY,
  displayFileName,
  formatBytes,
  validateArtworkSelection,
  type ArtworkFileMeta,
  type ArtworkRejection,
} from "../artwork-policy";

interface ArtworkPickerProps {
  files: readonly ArtworkFileMeta[];
  onFilesChange: (files: ArtworkFileMeta[]) => void;
  disabled?: boolean;
}

/**
 * Artwork selection UI for the Phase 1 demo.
 *
 * Only each file's name, size and declared type are kept. The File objects are
 * dropped immediately: contents are never read, previewed, uploaded or stored.
 */
export function ArtworkPicker({ files, onFilesChange, disabled = false }: ArtworkPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [rejections, setRejections] = useState<ArtworkRejection[]>([]);
  const hintId = useId();
  const atLimit = files.length >= ARTWORK_POLICY.maxFiles;

  function handleSelection(event: React.ChangeEvent<HTMLInputElement>) {
    const incoming = Array.from(event.target.files ?? [], (file) => ({
      name: file.name,
      size: file.size,
      type: file.type,
    }));
    // Reset so choosing the same file again fires a change event.
    event.target.value = "";
    if (incoming.length === 0) return;

    const result = validateArtworkSelection(files, incoming);
    setRejections(result.rejected);
    if (result.accepted.length > 0) onFilesChange([...files, ...result.accepted]);
  }

  function removeFile(target: ArtworkFileMeta) {
    setRejections([]);
    onFilesChange(files.filter((file) => file !== target));
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ARTWORK_ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        onChange={handleSelection}
      />
      <button
        type="button"
        disabled={disabled || atLimit}
        aria-describedby={hintId}
        onClick={() => inputRef.current?.click()}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-raised/60 px-4 text-sm font-semibold text-foreground transition-colors hover:border-lime hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Upload aria-hidden="true" className="size-4" />
        {files.length === 0 ? "Add artwork" : atLimit ? "File limit reached" : "Add another file"}
      </button>
      <p id={hintId} className="mt-2 text-sm text-slate">
        {ARTWORK_POLICY_SUMMARY}
      </p>

      {files.length > 0 ? (
        <ul aria-label="Selected artwork" className="mt-3 space-y-2">
          {files.map((file) => {
            const name = displayFileName(file.name);
            return (
              <li
                key={`${file.name}-${file.size}`}
                className="flex items-center gap-3 rounded-lg border border-line bg-raised/60 py-1.5 pr-1.5 pl-3"
              >
                <FileText aria-hidden="true" className="size-4 shrink-0 text-lime" />
                <span className="min-w-0 flex-1 truncate text-sm" title={name}>
                  {name}
                </span>
                <span className="shrink-0 text-sm text-slate">{formatBytes(file.size)}</span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeFile(file)}
                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate transition-colors hover:bg-line hover:text-foreground"
                >
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Remove {name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div role="alert">
        {rejections.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm text-danger">
            {rejections.map((rejection, index) => (
              <li key={`${rejection.name}-${index}`}>
                <span className="font-semibold break-all">{rejection.name}</span> wasn&apos;t added.{" "}
                {rejection.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
