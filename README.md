# 🌌 Nexora - Your Mind, Amplified

**Nexora** is a multi-mode AI assistant experiment for developers, traders, and content creators, with a privacy-first backend proxy and English/Arabic (RTL) support.

> **Status:** archived older experiment — not part of the current Digital Health and Systems Engineering portfolio. It is kept runnable and tested, but it is not actively developed. Without an API key it runs a clearly labelled demo simulation (below); real answers need your own Qwen key.

---

## 🏗️ Architecture

Nexora follows a modern, decoupled architecture ensuring security and performance.

![Architecture Diagram](./assets/architecture.png)

### **Core Components**
- **Frontend (Vanilla JS)**: A lightweight, modular frontend using a reactive state management pattern.
- **State Management**: Centralized state handling (`state.js`) ensuring UI consistency.
- **i18n System**: Built-in support for multi-language switching (English/Arabic).
- **Secure Backend (Node.js/Express)**: A robust server-side proxy that handles API communication securely, keeping sensitive keys protected.
- **AI Integration**: Powered by Qwen (Alibaba Cloud DashScope, OpenAI-compatible endpoint) via the secure backend proxy — the API key is held server-side only.

---

## 📸 Screenshots

### **Landing Page**
A clean, professional entry point highlighting Nexora's core value propositions.
![Landing Page](./assets/screenshots/landing_page.webp)

### **Developer Mode**
Optimized for code analysis, debugging, and pair programming.
![Developer Mode](./assets/screenshots/developer_mode.webp)

### **Trader Mode**
Focused on market sentiment analysis and trading psychology.
![Trader Mode](./assets/screenshots/trader_mode.webp)

### **Social Content Mode**
Generate platform-specific content for Twitter, LinkedIn, and more.
![Social Mode](./assets/screenshots/social_mode.webp)

---

## 🚀 Key Features
- **Multi-Mode Interface**: Switch contexts instantly between Dev, Trade, and Social modes.
- **Privacy-First**: Secure handling of data and API keys through a dedicated backend proxy.
- **Bilingual Support**: Seamless transition between English and Arabic (RTL support).
- **Responsive Design**: Modern, dark-themed UI optimized for all screen sizes.

---

## 🛠️ Getting Started

### **Prerequisites**
- **Node.js 18+**
- **npm** or **yarn**

### **Installation & Setup**
1. **Clone the repository**:
   ```bash
   git clone https://github.com/YOUR_USERNAME/nexora.git
   cd nexora
   ```

2. **Backend Configuration**:
   Navigate to the server directory and set up your environment variables:
   ```bash
   cd server
   cp .env.example .env
   # Open .env and set QWEN_API_KEY to your DashScope API key
   ```

3. **Install Dependencies** (still inside `server/`):
   ```bash
   npm install
   ```

4. **Run the Application** (still inside `server/`):
   ```bash
   npm start
   ```
   The application will be available at `http://localhost:3001`.

### Demo mode (no key needed)

Without `QWEN_API_KEY` the server starts in **demo simulation mode**:
replies are deterministic hand-written templates, every reply is labelled
`[Demo simulation — no AI model was called]`, and the UI shows a demo
notice above it. It exists so the app can be run and clicked through
before configuring a key — it is not an AI answer and never pretends
to be one. `GET /api/health` reports `"demo": true` in this mode.
Set `NEXORA_DEMO=1` to force the simulation even with a key, or
`NEXORA_DEMO=0` to disable it (a missing key then returns an honest
`503` instead of a simulated reply).

### Configuring a real Qwen key, step by step

1. Create an Alibaba Cloud DashScope account and generate an API key
   in the DashScope console (Model Studio → API Keys).
2. `cd server && cp .env.example .env`
3. Edit `server/.env` and set `QWEN_API_KEY=` to your key. Never commit
   `.env` (it is gitignored) and never put the key in frontend code —
   the backend proxy holds it server-side only.
4. Optional overrides in the same file: `QWEN_MODEL`, `QWEN_BASE_URL`,
   `PORT`. Run settings that are not secrets (temperatures per mode,
   prompt length cap, rate limit, timeouts) live in `params.json` at
   the repo root; environment variables override them.
5. `npm install && npm start`, then check
   `http://localhost:3001/api/health` — real mode reports
   `"demo": false, "keyConfigured": true`.

### Tests, CI, and local evaluation

```bash
npm test        # from the repo root; no API key or network needed
npm run eval    # local contract checks (see below)
```

The test suite (Node's built-in runner) covers mode prompts and their
guardrails, request validation, config/demo resolution, demo labelling,
frontend formatting/escaping, i18n key parity, and the HTTP API with a
stubbed upstream provider. GitHub Actions runs tests + eval on Node 20
and 22 for every push and pull request.

`npm run eval` runs the cases in `eval/cases.json`: prompt-contract,
demo-labelling, and validation checks. **It does not measure model
answer quality** — no model is called. See `docs/evaluation.md` for
what was actually run and what it does not prove.

### Docker

```bash
docker build -t nexora .
docker run --rm -p 3001:3001 nexora                      # demo simulation
docker run --rm -p 3001:3001 -e QWEN_API_KEY=... nexora  # real mode
```

---

## 📝 License
No license file is currently present in this repository. Contact the
repository owner before reusing or redistributing this project.
