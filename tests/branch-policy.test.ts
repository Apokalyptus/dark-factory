import test from "node:test";
import assert from "node:assert/strict";
import { assertBranch } from "../templates/branch-policy.ts";

const clean = {
  base: "main",
  current: "main",
  dirty: false,
  branches: [],
  openPR: false,
};

test("DF_2_AC_1", () => {
  const custom = { ...clean, base: "develop", current: "develop" };

  assert.throws(() => assertBranch({ ...custom, current: "" }), {
    name: "Error",
    message: /develop/,
  });
  assert.throws(() => assertBranch({ ...custom, current: "main" }), {
    name: "Error",
    message: /develop/,
  });
  assert.throws(
    () => assertBranch({ ...clean, base: "" }),
    /base.*missing|missing.*base/i,
  );
  assert.throws(
    () => assertBranch({ ...clean, base: "", current: "" }),
    /base.*missing|missing.*base/i,
  );
  assert.throws(
    () => assertBranch({ ...clean, dirty: true }),
    /dirty|uncommitted/i,
  );
  assert.throws(
    () => assertBranch({ ...custom, dirty: true }),
    /dirty|uncommitted/i,
  );
  assert.doesNotThrow(() => assertBranch(clean));
  assert.doesNotThrow(() => assertBranch(custom));
});

test("DF_2_AC_2", () => {
  const ticket = { ...clean, ticket: "2" };
  const branches = ["main", "factory/issue-2-fix"];
  const duplicatePR =
    /duplicate.*(?:pull request|PR)|(?:pull request|PR).*already/i;

  assert.throws(() => assertBranch({ ...clean, openPR: true }), duplicatePR);
  assert.throws(() => assertBranch({ ...ticket, openPR: true }), duplicatePR);
  assert.throws(
    () => assertBranch({ ...ticket, branches }),
    /factory\/issue-2-fix/,
  );
  assert.doesNotThrow(() =>
    assertBranch({
      ...ticket,
      branches: [
        "factory/issue-20-fix",
        "factory/issue-3-fix",
        "other/factory/issue-2-fix",
      ],
    }),
  );
  assert.doesNotThrow(() => assertBranch({ ...clean, branches }));
});
