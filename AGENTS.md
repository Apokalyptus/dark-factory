# Builder scope

After the initial publication, implement changes on ticket branches and submit pull requests. Never push directly to main. Link the requirement, implementation commit and executed test evidence in each PR.

When changing setup or the project boundary, read docs/architecture.md and the linked decisions. When changing defaults or YAML, update docs/configuration.md and keep Quick and Advanced compatible. Explain each new choice in plain English with an example and its consequences.

Test generation only in disposable sibling directories. Run `npm run check` and `npm test`; distinguish skipped isolation tests from passes. Follow docs/acceptance.md for live trials. Obtain permission before paid model calls, global installs, pushes or external repository creation.
