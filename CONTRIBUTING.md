# Contributing

Thank you for helping improve plane-dsh-plugin.

## Before you start

- Search existing issues and pull requests before opening a duplicate.
- Use a GitHub issue for a substantial feature or architecture change before investing in an implementation.
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

Requirements:

- Node.js 22.19 or newer.
- pnpm 10.34.5 or a compatible pnpm 10 release.

```sh
git clone https://github.com/Bene-2020/plane-dsh-plugin.git
cd plane-dsh-plugin
pnpm install --frozen-lockfile
pnpm test
pnpm run test:coverage
```

The repository uses a pnpm workspace. Internal packages are private; the root package assembles the public DSH bundle.

## Making changes

- Keep changes focused and avoid unrelated formatting rewrites.
- Add or update tests for observable behavior.
- Preserve project-context isolation in every remote read and write.
- Never add credentials, local database files, logs, packaged tarballs, or absolute workstation paths.
- Use DSH semantic tokens and CSS Modules for client UI changes.
- Update README, configuration docs, architecture decisions, and the changelog when behavior or public interfaces change.

## Validation

Before opening a pull request, run:

```sh
pnpm test
pnpm run test:coverage
git diff --check
```

`pnpm test` includes the full build and package-contract check. Client coverage must remain at 100% for statements, branches, functions, and lines.

## Pull requests

A pull request should explain:

- The problem and intended behavior.
- The implementation approach and important trade-offs.
- Tests that prove the change.
- Any migration, configuration, security, or compatibility impact.

Small, reviewable commits are preferred. Maintainers may ask for a focused follow-up or an architecture decision record when a change introduces a long-lived constraint.

## License

By contributing, you agree that your contributions are licensed under the repository's [MIT License](LICENSE).
