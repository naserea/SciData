# VeriStat Lab — Desktop packaging

## Included

- Electron desktop shell for Windows 10/11 x64 and macOS Intel x64 / Apple Silicon arm64.
- Existing React/Vite renderer and Express API retained.
- Express runs as an Electron utility process and binds only to **127.0.0.1** on a dynamically selected local port.
- GitHub Actions builds installers on version-tag pushes and uploads artefacts to the matching GitHub Release.
- The root `LICENSE` file is explicitly included in each packaged desktop application.

## Local build

Requirements: Node.js 22 LTS and npm 10+.

```bash
npm install
npm run lint
npm test
npm install --no-save electron@^40.0.0 electron-builder@^26.0.12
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
3. GitHub Actions builds Windows x64 and macOS x64/arm64 installers. After all three builds succeed, the publish job creates the GitHub Release if it does not already exist, then uploads the installers.

## Gemini API key

Never embed a Gemini API key in the application, source code, installer, or GitHub Actions. The existing server reads `GEMINI_API_KEY` from its process environment. The desktop shell inherits the environment available when launched. A future Settings UI should store a user-provided key in the operating system credential store rather than localStorage or a plain-text file.

## Signing and notarisation

This pipeline currently produces unsigned Windows installers and explicitly unsigned macOS builds because no signing certificates are configured. On macOS, Gatekeeper may block the first launch or show an unidentified-developer warning. Users may need to remove the quarantine attribute or use Finder's Open Anyway flow; this is a local workaround, not a substitute for signing. The project does not claim Apple Developer ID signing or notarisation. For frictionless public macOS distribution, enrol in the Apple Developer Program, configure a Developer ID Application certificate and notarisation credentials as GitHub Actions secrets, then enable hardened-runtime signing and notarisation. Windows SmartScreen may likewise warn until a trusted code-signing certificate is configured.

### First launch on macOS (unsigned build)

1. Drag `VeriStat Lab.app` from the DMG into Applications.
2. In Finder, Control-click the app and choose **Open**, then confirm **Open** if macOS offers that option.
3. If Gatekeeper still blocks the app, use **System Settings → Privacy & Security → Open Anyway** only if you downloaded the installer from this repository's official Releases page and have verified its provenance. Do not use this workaround for files from untrusted sources.

## Verification still required

Run installers on clean Windows and macOS machines and verify file import/export, persistence, PDF processing, and AI endpoints. Google Fonts in the current web UI still require an internet connection unless bundled locally.
