import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { digest, type Evidence, type Job } from "./evidence.ts";

export const checkpointSteps = [
  "ready",
  "worktree",
  "implemented",
  "tested",
  "revalidated",
  "tester-reviewed",
  "reviewed",
  "committed",
  "published",
] as const;
export type CheckpointStep = (typeof checkpointSteps)[number];

const evidence = z.object({
  tree: z.string().regex(/^[a-f0-9]{40,64}$/),
  command: z.string(),
  at: z.string(),
  durationMs: z.number().nonnegative(),
  outputHash: z.string().regex(/^[a-f0-9]{64}$/),
  cases: z.array(z.unknown()),
});

export const checkpointSchema = z.object({
  version: z.literal(1),
  runId: z.string().regex(/^\d+-\d+$/),
  ticket: z.string().regex(/^\d+$/),
  ticketHash: z.string().regex(/^[a-f0-9]{64}$/),
  policyHash: z.string().regex(/^[a-f0-9]{64}$/),
  configHash: z.string().regex(/^[a-f0-9]{64}$/),
  source: z.string().min(1),
  startedAt: z.string(),
  base: z.string().min(1),
  startCommit: z.string().regex(/^[a-f0-9]{40,64}$/),
  branch: z.string().regex(/^factory\/issue-\d+-\d+$/),
  worktree: z.string().min(1),
  step: z.enum(checkpointSteps),
  attempt: z.number().int().nonnegative(),
  tree: z
    .string()
    .regex(/^[a-f0-9]{40,64}$/)
    .optional(),
  worktreeHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  evidence: evidence.optional(),
  reviews: z.array(z.string()).default([]),
  feedback: z.string().default(""),
  retries: z.object({
    checks: z.number().int().nonnegative(),
    review: z.number().int().nonnegative(),
  }),
  commit: z
    .string()
    .regex(/^[a-f0-9]{40,64}$/)
    .optional(),
  pr: z.string().default(""),
  importedFrom: z.record(z.string(), z.string()).optional(),
  updatedAt: z.string(),
});
export type Checkpoint = z.infer<typeof checkpointSchema>;

export function checkpointPath(root: string, runId: string) {
  if (!/^\d+-\d+$/.test(runId)) throw Error("Invalid run ID.");
  return join(root, ".factory", "reports", runId, "checkpoint.json");
}

export function writeCheckpoint(root: string, checkpoint: Checkpoint) {
  const path = checkpointPath(root, checkpoint.runId);
  const parsed = checkpointSchema.parse(checkpoint);
  const temporary = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(temporary, JSON.stringify(parsed, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  renameSync(temporary, path);
}

export function readCheckpoint(root: string, runId: string): Checkpoint {
  const path = checkpointPath(root, runId);
  if (
    !existsSync(path) ||
    !lstatSync(path).isFile() ||
    lstatSync(path).nlink !== 1
  )
    throw Error(`Checkpoint not found or not a regular file: ${runId}`);
  const parsed = checkpointSchema.safeParse(
    JSON.parse(readFileSync(path, "utf8")),
  );
  if (!parsed.success)
    throw Error(
      `Invalid checkpoint ${runId}: ${parsed.error.issues[0]?.message}`,
    );
  if (parsed.data.runId !== runId)
    throw Error("Checkpoint run ID does not match its directory.");
  return parsed.data;
}

export function initialCheckpoint(
  root: string,
  job: Job,
  runId: string,
  startCommit: string,
  branch: string,
  worktree: string,
  base: string,
  source: string,
  startedAt: string,
): Checkpoint {
  return {
    version: 1,
    runId,
    ticket: job.id,
    ticketHash: digest(job.body),
    policyHash: digest(
      readFileSync(join(root, ".factory/definition-of-ready.md"), "utf8"),
    ),
    configHash: digest(readFileSync(join(root, ".factory/setup.yaml"), "utf8")),
    source,
    startedAt,
    base,
    startCommit,
    branch,
    worktree,
    step: "ready",
    attempt: 0,
    reviews: [],
    feedback: "",
    retries: { checks: 0, review: 0 },
    pr: "",
    updatedAt: new Date().toISOString(),
  };
}

export function advanceCheckpoint(
  root: string,
  previous: Checkpoint,
  step: CheckpointStep,
  update: Partial<Checkpoint> = {},
  allowRetry = false,
) {
  if (
    !allowRetry &&
    checkpointSteps.indexOf(step) < checkpointSteps.indexOf(previous.step)
  )
    throw Error(
      `Checkpoint cannot move backwards from ${previous.step} to ${step}.`,
    );
  const next = {
    ...previous,
    ...update,
    step,
    updatedAt: new Date().toISOString(),
  };
  for (const key of [
    "runId",
    "ticket",
    "ticketHash",
    "policyHash",
    "configHash",
    "source",
    "startedAt",
    "base",
    "startCommit",
    "branch",
    "worktree",
    "importedFrom",
  ] as const)
    if (next[key] !== previous[key])
      throw Error(`Checkpoint identity field ${key} cannot change.`);
  writeCheckpoint(root, next);
  return next;
}

export function checkpointEvidence(
  checkpoint: Checkpoint,
): Evidence | undefined {
  return checkpoint.evidence as Evidence | undefined;
}
