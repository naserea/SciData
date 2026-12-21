# VeriStat Lab — Desktop packaging

## Included

- Electron desktop shell for Windows 10/11 x64 and macOS Intel x64 / Apple Silicon arm64.
- Existing React/Vite renderer and Express API retained.
- Express runs as an Electron utility process and binds only to **127.0.0.1** on a dynamically selected local port.
- GitHub Actions builds installers on version-tag pushes and uploads artefacts to the matching GitHub Release.
- The root `LICENSE` file is included in each packaged desktop application.

## Local build

Requirements: Node.js 22 LTS and npm 10+.

```bash
npm install
npm run lint
npm test
npm run build:desktop
```

Platform-specific commands:

```bash
npm run dist:win
npm run dist:mac
```

Build output is written to `release/`.

## Release process

1. Ensure the app version in `package.json` matches the intended release (currently 1.0.2).
2. Push a version tag, for example `v1.0.2`.
3. Create a GitHub Release for that tag (draft is acceptable).
4. GitHub Actions builds Windows x64 and macOS x64/arm64 installers, then uploads them to the matching release.

## Gemini API key

Never embed a Gemini API key in the application, source code, installer, or GitHub Actions. The existing server reads `GEMINI_API_KEY` from its process environment. The desktop shell inherits the environment available when launched. A future Settings UI should store a user-provided key in the operating system credential store rather than localStorage or a plain-text file.

## Signing and notarisation

This initial pipeline does not sign Windows binaries or notarise macOS applications. Public distribution may therefore show SmartScreen/Gatekeeper warnings. Add a Windows code-signing certificate and Apple Developer ID/notarisation credentials as GitHub Actions secrets before broad public distribution.

## Verification still required

Run installers on clean Windows and macOS machines and verify file import/export, persistence, PDF processing, and AI endpoints. Google Fonts in the current web UI still require an internet connection unless bundled locally.
