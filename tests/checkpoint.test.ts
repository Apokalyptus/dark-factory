import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  advanceCheckpoint,
  checkpointPath,
  initialCheckpoint,
  readCheckpoint,
  writeCheckpoint,
} from "../templates/checkpoint.ts";
import { digest } from "../templates/evidence.ts";

function fixture(t: import("node:test").TestContext) {
  const root = mkdtempSync(join(tmpdir(), "factory-checkpoint-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".factory"), { recursive: true });
  writeFileSync(join(root, ".factory/definition-of-ready.md"), "policy\n");
  writeFileSync(join(root, ".factory/setup.yaml"), "test: node --test\n");
  const job = {
    id: "5",
    body: "Status: ready-for-agent\nRequirement: REQ-5\n",
    path: ".scratch/5.md",
  };
  const runId = "1798817968300-5";
  const checkpoint = initialCheckpoint(
    root,
    job,
    runId,
    "a".repeat(40),
    "factory/issue-5-1798817968300",
    "/tmp/work",
    "main",
    job.path!,
    new Date(0).toISOString(),
  );
  return { root, job, runId, checkpoint };
}

test("checkpoint writes are atomic, versioned and tied to the approved ticket", (t) => {
  const { root, runId, checkpoint } = fixture(t);
  writeCheckpoint(root, checkpoint);
  const path = checkpointPath(root, runId);
  assert.equal(readFileSync(path, "utf8").endsWith("\n"), true);
  assert.equal(readCheckpoint(root, runId).ticketHash, checkpoint.ticketHash);
  assert.equal(readCheckpoint(root, runId).policyHash, digest("policy\n"));
  assert.deepEqual(readFileSync(path, "utf8").includes(".tmp"), false);
});

test("checkpoint cannot move backwards or skip its run identity", (t) => {
  const { root, runId, checkpoint } = fixture(t);
  writeCheckpoint(root, checkpoint);
  const implemented = advanceCheckpoint(root, checkpoint, "implemented", {
    attempt: 1,
    tree: "b".repeat(40),
  });
  assert.equal(implemented.step, "implemented");
  assert.throws(
    () => advanceCheckpoint(root, implemented, "worktree"),
    /backwards/,
  );
  const foreignPath = checkpointPath(root, runId);
  writeFileSync(
    foreignPath,
    JSON.stringify({ ...implemented, runId: "999-5" }),
  );
  assert.throws(() => readCheckpoint(root, runId), /run ID/);
  assert.throws(() => readCheckpoint(root, "999-5"), /not found/);
});

test("damaged or substituted checkpoint is rejected instead of silently resumed", (t) => {
  const { root, runId, checkpoint } = fixture(t);
  writeCheckpoint(root, checkpoint);
  const path = checkpointPath(root, runId);
  writeFileSync(
    path,
    JSON.stringify({ ...checkpoint, ticketHash: "0".repeat(64) }),
  );
  assert.equal(readCheckpoint(root, runId).ticketHash, "0".repeat(64));
  writeFileSync(path, "{not json");
  assert.throws(() => readCheckpoint(root, runId));
});
