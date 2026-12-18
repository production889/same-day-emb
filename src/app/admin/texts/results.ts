/** What staff are told after trying to send a text. */
export const RESULTS: Record<string, string> = {
  sent: "Text sent.",
  empty: "Write a message or add a picture before sending.",
  picture: "Only PNG and JPG pictures can be texted, up to 5 at a time. Nothing was sent.",
  off: "Texting isn't set up yet, so nothing was sent.",
  "no-phone": "That number can't be texted.",
  "opted-out": "This customer replied STOP, so they can't be texted until they reply START.",
  failed: "The text didn't go through. Try again in a minute.",
};

/** What staff are told after saving an internal note. */
export const NOTE_RESULTS: Record<string, string> = {
  saved: "Note saved. Nobody was tagged.",
  tagged: "Note saved, and they've been told.",
  unknown: "Note saved, but a name after an @ isn't anyone here, so that person wasn't told. Check who is tagged.",
};
