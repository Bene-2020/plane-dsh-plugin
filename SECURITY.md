# Security Policy

## Supported versions

Security fixes are applied to the latest released minor version.

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |
| Earlier versions | No |

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability.

Use **Report a vulnerability** in the repository's Security tab to create a private GitHub Security Advisory. Include:

- The affected version or commit.
- Reproduction steps or a minimal proof of concept.
- The expected security boundary and observed impact.
- Any suggested mitigation, if known.

You should receive an acknowledgement within seven days. We will coordinate validation, remediation, disclosure timing, and credit through the private advisory.

## Sensitive data boundaries

The plugin is designed so that Plane credentials stay in DSH's credential provider. Reports must never include real API keys, `.credentials.yaml`, local SQLite databases, full transcripts, proprietary source code, or unredacted logs.
