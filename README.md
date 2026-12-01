# TeamAtCommand (TAC)

**Interactive 2.5D Isometric Virtual Office for Autonomous AI Engineering, Marketing & Operations Teams — Web, Mobile PWA & Android App.**

## Highlights

- **2.5D Isometric Studio Office:** Cel-shaded chibi AI employees walk across desks, lounge, conference room, and the CEO desk with live handoffs, speech bubbles, animated scrolling code screens, blinking server racks, and automatic local-clock lighting (Daylight / Golden Hour / Night).
- **Multi-AI Provider & API Key Manager:** Switch between **Google Gemini**, **OpenAI**, **Anthropic Claude**, **OpenRouter (200+ models)**, **DeepSeek**, and **Local Ollama / LM Studio** — with built-in live **Test Connection** and configurable **Budget Cap (or Unlimited `∞`)**.
- **Dual-Mode Mobile App (Android APK + Installable PWA):**
  - **On-Device Standalone Mode:** Works immediately on Android/iOS with zero server setup — paste your AI API key in **AI & Keys** (or connect Local Ollama) to run live AI agents.
  - **Connected Server Mode:** Optionally paste your PC, Ubuntu VPS, or Tailscale TAC Server URL in **Connect → Mobile Runtime** to unlock full Linux/SSH shell execution, SQLite persistence, and Git PR creation.
- **4-Tab Workspace:** `Inbox` (Boss Approval Gates & Activity) · `Studio` (Live Preview, Code Editor, Diffs, QA Terminal & Docs) · `Sprint` (Kanban Board, Team Hiring & Playbook Memory) · `Connect` (Mobile Runtime, AI Keys, Local/SSH & GitHub/Discord/ClickUp/Trello/Slack/Linear/Webhook Integrations).

## Install as Mobile App

1. **Android Native App:** Download `TeamAtCommand-v1.0.7.apk` from the latest GitHub Release and install directly on your Android device.
2. **Android / iOS PWA:** Open the live GitHub Pages URL in Chrome (Android) or Safari (iPhone) and tap **Add to Home Screen**.

## Self-Host Optional TAC Backend (PC / Ubuntu / Termux)

```bash
npm --prefix server install && npm --prefix client install
npm run build
npm run start
```

Server runs on port `4175` by default (`PORT=4175`). Enter `http://<your-ip>:4175` inside **Connect → Mobile Runtime** on your phone to bridge directly to your machine.

## Rebuild Android APK Locally

```bash
npm run sync:mobile
./client/android/gradlew -p client/android assembleRelease
```
