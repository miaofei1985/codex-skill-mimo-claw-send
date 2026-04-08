# Codex Skill: MiMo Claw Send

This repository publishes the `mimo-claw-send` Codex skill as a reusable package.

## What It Does

The skill restores a Xiaomi MiMo Studio session from exported browser-state files and sends a prompt into an available MiMo Claw session.

It can:

- restore the logged-in site state from cookies and localStorage exports
- confirm MiMo Claw is available
- create MiMo Claw if the session is not already active
- inject a prompt from a UTF-8 file or CLI argument
- report prompt-send status and write screenshots for debugging

## Repository Layout

```text
.
|-- README.md
|-- LICENSE
|-- .gitignore
`-- mimo-claw-send/
    |-- SKILL.md
    |-- package.json
    |-- package-lock.json
    |-- agents/openai.yaml
    `-- scripts/
```

## Skill Folder

The installable skill lives in [mimo-claw-send/SKILL.md](./mimo-claw-send/SKILL.md).

## Setup

```powershell
powershell -ExecutionPolicy Bypass -File .\mimo-claw-send\scripts\bootstrap.ps1
```

## Example

```powershell
node .\mimo-claw-send\scripts\mimo_claw_send.js `
  --cookies "C:\Users\Administrator\Downloads\cookies_20260408_155540.json" `
  --local-storage "C:\Users\Administrator\Downloads\localStorage_20260408_155500.json" `
  --prompt-file "C:\Users\Administrator\Documents\task.txt"
```

## Notes

- `--prompt-file` is the recommended path for Chinese or multiline prompts.
- Do not commit exported cookies, localStorage files, or user prompts containing secrets.
- The script uses an isolated Playwright context rather than the user's everyday browser profile.

## License

MIT
