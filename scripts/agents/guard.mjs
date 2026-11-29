// Runs in the builder workflow before anything else. Gathers the facts from the event,
// asks decide(), applies labels, and writes run=true|false for the next job.
// Every value arrives through the environment, never pasted into a shell command.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

import { decide, parseAllowList } from "./decide.mjs";

const env = process.env;
const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
const repo = env.GITHUB_REPOSITORY;
const eventName = env.GITHUB_EVENT_NAME;

const number =
  eventName === "workflow_dispatch" ? (env.INPUT_PR ?? "") : String(event.issue?.number ?? event.pull_request?.number ?? "");

function gh(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] });
}

let labels = [];
if (/^\d+$/.test(number)) {
  labels = JSON.parse(gh(["api", `repos/${repo}/issues/${number}/labels`, "--paginate"])).map((label) => label.name);
}

const decision = decide({
  enabled: env.AGENTS_ENABLED === "true",
  hasAuth: env.HAS_CLAUDE_AUTH === "true",
  event: eventName,
  actor: env.GITHUB_ACTOR ?? "",
  actorType: event.sender?.type ?? "",
  association: event.comment?.author_association ?? event.issue?.author_association ?? "",
  allowedUsers: parseAllowList(env.AGENT_ALLOWED_USERS),
  body: event.comment?.body ?? event.issue?.body ?? "",
  labels,
  mode: env.INPUT_MODE ?? "",
  pr: env.INPUT_PR ?? "",
  task: env.INPUT_TASK ?? "",
});

console.log(`${decision.run ? "RUN" : "STOP"}: ${decision.reason}`);

if (decision.addLabels.length > 0 && /^\d+$/.test(number)) {
  gh(["api", "-X", "POST", `repos/${repo}/issues/${number}/labels`, "--input", "-"], JSON.stringify({ labels: decision.addLabels }));
  if (!decision.run) {
    gh(["api", "-X", "POST", `repos/${repo}/issues/${number}/comments`, "--input", "-"], JSON.stringify({ body: `Agents paused: ${decision.reason}` }));
  }
}

appendFileSync(env.GITHUB_OUTPUT, `run=${decision.run}\nnumber=${number}\n`);
appendFileSync(env.GITHUB_STEP_SUMMARY, `**${decision.run ? "Run" : "Stop"}**: ${decision.reason}\n`);
