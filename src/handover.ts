import { spawnSync } from "node:child_process";
import { output, run, type Config } from "../templates/shared.ts";
import type { UI } from "./survey.ts";

export const quote = (path: string) => `'${path.replaceAll("'", "'\\''")}'`;

export async function handover(
  root: string,
  c: Config,
  ui: UI,
  unattended: boolean,
) {
  console.log(
    "\nProject files prepared. No product code created. Checking your project now…",
  );
  const ok =
    spawnSync("./factory", ["doctor"], { cwd: root, stdio: "inherit" })
      .status === 0;
  const enter = `cd ${quote(root)}`;
  if (!ok) {
    console.log(`\nYour files are saved, but setup is not ready for handover.
You do not need to repeat the survey. Fix the items listed above, then run:
  ${enter}
  ./factory doctor

Need help now? Run ./factory guide in that folder. It works without an AI account.
Once the check passes, run ${c.intake === "interactive" ? "./factory analyse to describe your idea" : "./factory guide and follow step 5 to check your tickets"}.`);
    process.exitCode = 2;
    return;
  }
  const interactive = c.intake === "interactive";
  const ticket =
    c.tracker === "github"
      ? "On GitHub, check the issue description and add the ready-for-agent label only when you approve it."
      : "Copy .scratch/example.md to a new numbered file such as .scratch/1.md. Describe one job and set its first line to Status: ready-for-agent only when you approve it.";
  const prerequisites: string[] = [];
  if (c.gates.tests !== "active")
    prerequisites.push(
      "Choose a test command in .factory/setup.yaml (guide step 3).",
    );
  if (
    !output(root, "git", "ls-files", ".factory/setup.yaml") ||
    !output(root, "git", "rev-parse", "--verify", "HEAD") ||
    output(root, "git", "status", "--porcelain", "--untracked-files=no")
  )
    prerequisites.push(
      "Review your files and save a clean Git snapshot (guide step 4).",
    );
  if (!output(root, "bwrap", "--version"))
    prerequisites.push(
      "Install bubblewrap on Linux for isolated tests (guide step 6).",
    );
  const first = interactive ? "analyse" : "guide";
  console.log(`\nWhat next? Your project is independent of this builder.
${
  interactive
    ? `Recommended: start with a conversation. You do not need code or tickets yet.
Try saying: “I want to track unpaid invoices. Ask me one question at a time and show me an example.”
When the written requirements look right, approve them, save them and use ./factory plan to turn them into tickets.`
    : `Recommended: read the guide before starting a job. ${ticket}`
}
${prerequisites.length ? `\nBefore the worker can write code (you can still plan now):\n${prerequisites.map((p) => "  • " + p).join("\n")}` : "\nOnce you have approved a ticket, ./factory work --once processes one job for manual review."}`);
  let next: string = first;
  if (!unattended) {
    const actions = [
      "analyse",
      "cockpit",
      ...(prerequisites.length ? [] : ["work"]),
      "guide",
      "exit",
      "plan",
    ];
    const action = await ui.choose(
      "What would you like to do now? AI requests may cost money. Guide and exit do not call AI.",
      actions,
      first,
      {
        analyse:
          "Describe your idea to Pi and agree on what the software should do.",
        cockpit:
          "Open Herdr to work in terminal panes. It does not start a job.",
        work: `Process one approved ticket with AI. ${c.repository === "local" ? "Leaves a separate Git branch for review." : "Pushes a branch and opens a GitHub pull request."}`,
        guide:
          "Read a worked example, from your first idea to reviewing changes.",
        exit: "Finish now. You can resume later without repeating setup.",
        plan: "Already have an approved specification? Ask Pi to split it into small tickets.",
      },
    );
    ui.close();
    if (action !== "exit") {
      run(root, "./factory", action);
      if (action === "analyse") next = "plan";
      if (action === "plan" || action === "work") next = "guide";
    }
  }
  console.log(`\n${next === "plan" ? "Once you have saved an approved specification, turn it into tickets" : "Continue from your terminal"} — run one line at a time:
  ${enter}
  ./factory ${next}
${next === "guide" ? "For an approved ticket, see steps 5–6 before running ./factory work --once." : "For a step-by-step example, run ./factory guide in the project folder."}
To change your answers later, run this from the builder folder:
  ./setup --reconfigure ${quote(root)}`);
}
