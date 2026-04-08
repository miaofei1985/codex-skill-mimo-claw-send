---
name: mimo-claw-send
description: Restore Xiaomi MiMo Studio from exported browser-state JSON files and send a prompt into an available MiMo Claw session. Use when the user provides `cookies_*.json` and `localStorage_*.json` exports for `aistudio.xiaomimimo.com`, plus a prompt or UTF-8 prompt file, and wants Codex to inject a task directly into MiMo Claw.
---

# Mimo Claw Send

## Quick Start

- Use paired exports from the same successful browser session:
  - `cookies_*.json`
  - `localStorage_*.json`
- Prefer `--prompt-file` for Chinese or multiline prompts.
- Run `scripts/bootstrap.ps1` before first use.
- Run `node scripts/mimo_claw_send.js --cookies <abs-path> --local-storage <abs-path> --prompt-file <abs-path>`.

## Workflow

1. Validate inputs.
- Confirm the cookie file contains `.xiaomimimo.com`.
- Confirm the localStorage export contains `hasLoggedIn`.
- Require either `--prompt` or `--prompt-file`.
- Read prompt files as UTF-8.

2. Restore the site session.
- Launch a clean Playwright context with local Chrome.
- Inject cookies and localStorage before navigating.
- Open `https://aistudio.xiaomimimo.com/#/`.
- Treat the session as valid only if the page no longer shows `未登录`.

3. Ensure MiMo Claw is available.
- Call `/open-apis/user/mimo-claw/status`.
- If the session is not `AVAILABLE`, use the same creation flow as the login skill:
  - click `立即创建`
  - check the `role="checkbox"` agreement control
  - click `继续创建`
  - poll until the status endpoint reports `AVAILABLE`

4. Send the prompt.
- Fill the visible textarea whose placeholder contains `有问题`.
- Click the button with `data-track-id="claw-send-btn"`.
- Wait for the prompt text to appear in the page or for the timeout window to expire.

5. Report the result.
- Return login state, claw status, prompt preview, whether the send button fired, and screenshot paths.
- Never echo cookies, tokens, or full localStorage dumps.

## Commands

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\Administrator\.codex\skills\mimo-claw-send\scripts\bootstrap.ps1"

node "C:\Users\Administrator\.codex\skills\mimo-claw-send\scripts\mimo_claw_send.js" `
  --cookies "C:\Users\Administrator\Downloads\cookies_20260408_155540.json" `
  --local-storage "C:\Users\Administrator\Downloads\localStorage_20260408_155500.json" `
  --prompt-file "C:\Users\Administrator\Documents\task.txt"
```

## Script Outputs

- The script prints one JSON object to stdout.
- The JSON includes send status, prompt preview, MiMo session status, and screenshot paths.
- Default screenshots go to `%TEMP%\mimo-claw-send`.

## Troubleshooting

- If Chinese prompts look garbled, switch from `--prompt` to `--prompt-file`.
- If the page still shows `未登录`, ask the user for a fresh export from the same logged-in session.
- If the send button stays disabled, verify the textarea was filled and the page is on MiMo Claw rather than MiMo Chat.
- If the site changes DOM structure, re-check the textarea placeholder and `data-track-id="claw-send-btn"` selector.
