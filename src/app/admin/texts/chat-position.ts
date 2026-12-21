/** How close to the bottom (in pixels) still counts as reading the newest text. */
const NEAR_NEWEST = 48;

/** True when the conversation box is at (or near) its newest text, so new texts should keep it there. */
export function shouldStickToNewest(box: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR_NEWEST;
}
