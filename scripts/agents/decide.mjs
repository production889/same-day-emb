// Decides whether the builder may run. Pure logic, so it is unit-tested (decide.test.mjs).
// The workflow gathers the facts; nothing here talks to GitHub.

export const MAX_CORRECTION_CYCLES = 2;
export const OWNER_REVIEW_LABEL = "needs-owner-review";
export const CYCLE_LABEL_PREFIX = "agent-correction-";
export const WORKFLOW_ACTOR = "github-actions[bot]";

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const COMMENT_EVENTS = new Set(["issue_comment", "pull_request_review_comment", "issues"]);
const TASK_PATH = /^tasks\/\d{3}-[a-z0-9-]+\.md$/;

/** "a, b ,c" -> ["a","b","c"], lower-cased. GitHub logins are case-insensitive. */
export function parseAllowList(value) {
  return (value ?? "")
    .split(",")
    .map((login) => login.trim().toLowerCase())
    .filter((login) => login !== "");
}

const stop = (reason, extra = {}) => ({ run: false, reason, addLabels: [], ...extra });
const go = (reason, addLabels = []) => ({ run: true, reason, addLabels });

/**
 * @param {object} facts
 * @param {boolean} facts.enabled       the owner has switched the agents on
 * @param {boolean} facts.hasAuth       a Claude secret exists
 * @param {string}  facts.event         GitHub event name
 * @param {string}  facts.actor         login that caused the event
 * @param {string}  facts.actorType     "User" or "Bot"
 * @param {string}  facts.association   author association on comment events
 * @param {string[]} facts.allowedUsers logins the owner has allowed
 * @param {string}  facts.body          comment or issue text
 * @param {string[]} facts.labels       labels on the issue or pull request
 * @param {string}  facts.mode          "task" or "correction" on manual or workflow dispatch
 * @param {string}  facts.pr            pull request number on dispatch
 * @param {string}  facts.task          task file path on dispatch
 */
export function decide(facts) {
  if (!facts.enabled) return stop("Agents are switched off. The owner turns them on (docs/WORKFLOW.md).");
  if (!facts.hasAuth) return stop("No Claude secret is set for this repository.");

  const allowed = facts.allowedUsers ?? [];
  if (allowed.length === 0) return stop("No one is on the allow-list (AGENT_ALLOWED_USERS).");
  const actor = (facts.actor ?? "").toLowerCase();
  const labels = facts.labels ?? [];

  if (labels.includes(OWNER_REVIEW_LABEL)) {
    return stop(`Waiting for the owner. Remove the "${OWNER_REVIEW_LABEL}" label to let the agents continue.`);
  }

  if (COMMENT_EVENTS.has(facts.event)) {
    if (!(facts.body ?? "").includes("@claude")) return stop("No @claude mention.");
    if (facts.actorType !== "User") return stop("Only people can start the builder with a mention, not bots.");
    if (!TRUSTED_ASSOCIATIONS.has(facts.association)) return stop("The author does not have write access to this repository.");
    if (!allowed.includes(actor)) return stop(`${facts.actor} is not on the allow-list.`);
    return go(`Mention by ${facts.actor}.`);
  }

  if (facts.event === "workflow_dispatch") {
    if (facts.mode === "task") {
      if (!allowed.includes(actor)) return stop(`${facts.actor} is not on the allow-list.`);
      if (!TASK_PATH.test(facts.task ?? "")) return stop("The task must be a file like tasks/002-short-name.md.");
      return go(`Task ${facts.task} dispatched by ${facts.actor}.`);
    }
    if (facts.mode === "correction") {
      if (!/^\d+$/.test(facts.pr ?? "")) return stop("A correction needs a pull request number.");
      if (facts.actor !== WORKFLOW_ACTOR && !allowed.includes(actor)) {
        return stop(`${facts.actor} may not request a correction.`);
      }
      const cycles = labels.filter((label) => label.startsWith(CYCLE_LABEL_PREFIX)).length;
      if (cycles >= MAX_CORRECTION_CYCLES) {
        return stop(`${MAX_CORRECTION_CYCLES} automatic corrections are used up. The owner reviews next.`, {
          addLabels: [OWNER_REVIEW_LABEL],
        });
      }
      return go(`Automatic correction ${cycles + 1} of ${MAX_CORRECTION_CYCLES}.`, [`${CYCLE_LABEL_PREFIX}${cycles + 1}`]);
    }
    return stop("Unknown mode.");
  }

  return stop(`The builder does not run on "${facts.event}" events.`);
}
