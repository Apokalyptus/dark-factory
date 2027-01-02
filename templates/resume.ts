import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { git } from "./commands.ts";
import { digest, type Job } from "./evidence.ts";
import {
  checkpointSteps,
  readCheckpoint,
  type Checkpoint,
  type CheckpointStep,
} from "./checkpoint.ts";
import type { Guard } from "./branches.ts";

export type ResumePlan = {
  checkpoint: Checkpoint;
  job: Job;
  step: CheckpointStep;
  message: string;
};

function currentTicket(root: string, checkpoint: Checkpoint): Job {
  if (checkpoint.source.startsWith(".scratch/")) {
    const path = resolve(root, checkpoint.source);
    if (
      !path.startsWith(resolve(root, ".scratch") + "/") ||
      !existsSync(path) ||
      !lstatSync(path).isFile()
    )
      throw Error("Resume ticket is missing or unsafe.");
    const body = readFileSync(path, "utf8");
    const normalized = body.replace(/^Status: \S+/, "Status: ready-for-agent");
    if (digest(normalized) !== checkpoint.ticketHash)
      throw Error("Ticket changed since the checkpoint. Resume refused.");
    return { id: checkpoint.ticket, body: normalized, path: checkpoint.source };
  }
  throw Error("GitHub resume requires an explicit issue adapter check.");
}

export function planResume(
  root: string,
  guard: Guard,
  runId: string,
): ResumePlan {
  const checkpoint = readCheckpoint(root, runId);
  if (checkpoint.step === "published") {
    return {
      checkpoint,
      job: { id: checkpoint.ticket, body: "", path: checkpoint.source },
      step: checkpoint.step,
      message: `Run ${runId} is already published: ${checkpoint.pr || checkpoint.branch}`,
    };
  }
  const head = guard.inspect({
    expected: checkpoint.startCommit,
    ownBranch: checkpoint.branch,
    ticket: checkpoint.ticket,
    resume: true,
  });
  if (head !== checkpoint.startCommit)
    throw Error("Base commit changed. Resume refused.");
  if (guard.config.git.base_branch !== checkpoint.base)
    throw Error("Base branch changed. Resume refused.");
  if (
    digest(readFileSync(resolve(root, ".factory/setup.yaml"), "utf8")) !==
    checkpoint.configHash
  )
    throw Error("Factory configuration changed. Resume refused.");
  if (
    digest(
      readFileSync(resolve(root, ".factory/definition-of-ready.md"), "utf8"),
    ) !== checkpoint.policyHash
  )
    throw Error("Readiness policy changed. Resume refused.");
  if (checkpoint.source.startsWith("https://github.com/"))
    throw Error("GitHub resume is not enabled in this version.");
  const job = currentTicket(root, checkpoint);
  const expectedDir = resolve(root, "..", `.${basename(root)}-${runId}`);
  if (checkpoint.worktree !== expectedDir || !existsSync(expectedDir))
    throw Error("Checkpoint worktree is missing or has an unexpected path.");
  if (git(expectedDir, "branch", "--show-current") !== checkpoint.branch)
    throw Error("Checkpoint branch is not checked out in its worktree.");
  if (
    git(expectedDir, "rev-parse", "HEAD") !== checkpoint.startCommit &&
    !checkpoint.commit
  )
    throw Error("Worktree HEAD changed. Resume refused.");
  if (
    checkpoint.commit &&
    git(expectedDir, "rev-parse", "HEAD") !== checkpoint.commit
  )
    throw Error("Committed worktree changed. Resume refused.");
  if (checkpoint.step === "committed") {
    if (git(expectedDir, "status", "--porcelain", "--ignored"))
      throw Error("Published worktree is dirty. Resume refused.");
  }
  const step =
    checkpointSteps[
      Math.min(
        checkpointSteps.indexOf(checkpoint.step) + 1,
        checkpointSteps.length - 1,
      )
    ];
  return {
    checkpoint,
    job,
    step,
    message: `Resume ${runId} at ${checkpoint.step}; next safe step: ${step}`,
  };
}
