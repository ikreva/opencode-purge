# Security Policy & Authorized Use

## Authorized Security Testing Notice

The optional **Red Team mode** in `opencode-purge` is **disabled by default** and is intended strictly for **authorized security assessments, penetration testing with explicit written permission, CTF competitions, and defensive research in isolated lab environments**.

- Users are solely responsible for obtaining proper authorization and complying with all applicable local and international laws.
- `opencode-purge` does **not** bundle, download, or silently install any offensive binary tools.
- Secret values such as `FOFA_KEY` are stored only in the user's private local data directory (`0o600` on POSIX), masked in the UI, and never logged or sent to external services by this plugin.
- `REDTEAM_VPS_KEY` accepts only a local SSH private key **file path** and rejects pasted PEM private key blocks.

## Reporting a Vulnerability

If you discover a security vulnerability in `opencode-purge` (such as secret leakage, SQL/command injection, prototype pollution, or unintended privilege/env exposure):

1. **Do not** open a public issue with exploit details.
2. Report it privately via GitHub Security Advisories on this repository.
3. Include a minimal reproduction, affected version, and runtime environment (OS, Node/Bun version, OpenCode Desktop or CLI/TUI).

We will acknowledge reports promptly and coordinate a fix before public disclosure.
