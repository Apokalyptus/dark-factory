# Version builder and blueprint together

Use the SemVer version in package.json for builder and blueprint; schema and product versions are separate. During 0.x document incompatible changes explicitly. For a release, run acceptance checks, update the changelog and package lock, commit conventionally, tag `vX.Y.Z` and publish release notes only after approval.
