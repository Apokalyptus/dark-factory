# Dark Factory

The builder prepares an independent development process for one project at a time.

## Language

**Blueprint**: The reusable design and default behavior from which instances are generated.

**Builder**: The setup tool that applies the blueprint to a project.

**Instance**: The project-owned factory that operates independently after handover.

**Handover**: The point where the project takes control from the builder.

**Ticket**: A small unit of work with acceptance criteria and an approval state.

**Worker**: The coordinator that takes an approved ticket through implementation, checks and review.

**Gate**: A quality condition that must be met before work can advance.

**Run**: One identified attempt to move a ticket through the worker. A run has a stable ID, branch, worktree and report directory.

**Checkpoint**: The versioned record of a run's last safe step and the identity of its ticket, configuration, base and worktree.

**Resume**: An explicit continuation of an existing run after validating its checkpoint. Resume never creates a new ticket approval or skips a required gate.

**Import**: The creation of a new run from a preserved recovery worktree. Import records its source and requires fresh checks and reviews; it does not inherit earlier approvals.
