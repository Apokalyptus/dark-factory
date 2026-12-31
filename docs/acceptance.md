# Acceptance plan

Run `npm run check` and `npm test`. The automated suite creates disposable repositories. It does not purchase AI runs, publish files or modify your global configuration. A skipped bubblewrap test is not a successful worker test.

## Greenfield: live trial (requires approval)

1. Run `./setup --target ../temperature-demo`. Choose local or an explicitly approved private GitHub repository. Check that the summary names only the intended target. Confirm, then start `analyse`.
2. Ask for a command-line temperature converter. Agree on Celsius to Fahrenheit examples (0 → 32, −40 → −40), invalid input behavior and a runnable test command. Save the specification. Use `./factory plan` and inspect the resulting tickets.
3. Follow `./factory guide` to save the baseline, approve one small ticket and run `./factory work --once`. Verify the original branch is unchanged, the proposal contains tests, and `.factory/reports/` records the checks and reviews. For GitHub confirm the PR targets the selected branch and remains unmerged.
4. Check `./factory doctor` from the generated project without the builder checkout. Record results and failures before releasing.

## Brownfield: dogfooding

Use a separate clone of this builder so no trial modifies the source checkout. Run `./setup --target ../builder-trial` from the original checkout, select local storage, and verify that existing `AGENTS.md`, tests and history survive. Install dependencies in the trial. Choose a focused compatible check, e.g. `node --test tests/policy.test.ts` for an agreed new policy test. The whole integration suite creates nested worktrees and cannot run in the restricted worker environment. Approve a small improvement such as clearer test-command validation. Inspect the proposal and run the complete suite separately before merging. Do not mark the live trial passed based on fake Pi responses.
