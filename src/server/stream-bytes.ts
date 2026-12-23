import "server-only";

const PIECE_BYTES = 1024 * 1024;

/** A file's contents as a response body, sent in pieces. Vercel refuses a response over 4.5 MB unless it is streamed. */
export function streamBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (sent < bytes.byteLength) controller.enqueue(new Uint8Array(bytes.subarray(sent, sent + PIECE_BYTES)));
        sent += PIECE_BYTES;
        if (sent >= bytes.byteLength) controller.close();
      },
    },
    { highWaterMark: 0 },
  );
}
