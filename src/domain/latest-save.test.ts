import { describe, expect, it } from "vitest";

import { latestSaver } from "./latest-save";

/** A stand-in store whose saves finish only when the test says, one result per save. */
function fakeStore() {
  const calls: { value: string; finish: (ok: boolean) => void }[] = [];
  const send = (value: string) => new Promise<boolean>((resolve) => calls.push({ value, finish: resolve }));
  return { calls, send };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("latestSaver", () => {
  it("runs one save at a time and skips values replaced while waiting", async () => {
    const store = fakeStore();
    const results: { ok: boolean; confirmed: string }[] = [];
    const saver = latestSaver<string>("a", store.send, (result) => results.push(result));
    saver.save("b");
    saver.save("c");
    saver.save("d");
    expect(store.calls.map((call) => call.value)).toEqual(["b"]);
    store.calls[0]!.finish(true);
    await tick();
    expect(store.calls.map((call) => call.value)).toEqual(["b", "d"]);
    store.calls[1]!.finish(true);
    await tick();
    expect(results).toEqual([{ ok: true, confirmed: "d" }]);
    expect(saver.busy()).toBe(false);
  });

  it("keeps a later success after an earlier failure", async () => {
    const store = fakeStore();
    const results: { ok: boolean; confirmed: string }[] = [];
    const saver = latestSaver<string>("a", store.send, (result) => results.push(result));
    saver.save("b");
    saver.save("c");
    store.calls[0]!.finish(false);
    await tick();
    store.calls[1]!.finish(true);
    await tick();
    expect(results).toEqual([{ ok: true, confirmed: "c" }]);
  });

  it("falls back to the last stored value when the newest save fails", async () => {
    const store = fakeStore();
    const results: { ok: boolean; confirmed: string }[] = [];
    const saver = latestSaver<string>("a", store.send, (result) => results.push(result));
    saver.save("b");
    saver.save("c");
    store.calls[0]!.finish(true);
    await tick();
    store.calls[1]!.finish(false);
    await tick();
    expect(results).toEqual([{ ok: false, confirmed: "b" }]);
  });

  it("treats a save that throws as failed", async () => {
    const results: { ok: boolean; confirmed: string }[] = [];
    const saver = latestSaver<string>("a", () => Promise.reject(new Error("offline")), (result) => results.push(result));
    saver.save("b");
    await tick();
    expect(results).toEqual([{ ok: false, confirmed: "a" }]);
  });
});
