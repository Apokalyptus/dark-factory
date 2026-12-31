export function assertBranch(input: {
  base: string;
  current: string;
  dirty: boolean;
  ticket?: string;
  branches: string[];
  openPR: boolean;
}): void {
  const { base, current, dirty, ticket, branches, openPR } = input;

  if (openPR) {
    throw new Error("Duplicate work: a pull request is already open.");
  }
  if (!base) {
    throw new Error("The base branch is missing.");
  }
  if (current !== base) {
    throw new Error(
      `Expected base branch ${base}, found ${current || "detached HEAD"}.`,
    );
  }
  if (dirty) {
    throw new Error(
      "The working tree is dirty. Commit or stash changes first.",
    );
  }
  if (ticket !== undefined) {
    const prefix = `factory/issue-${ticket}-`;
    const duplicate = branches.find((branch) => branch.startsWith(prefix));
    if (duplicate) {
      throw new Error(
        `Duplicate work: branch ${duplicate} already exists for ticket ${ticket}.`,
      );
    }
  }
}
