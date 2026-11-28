# 🌌 Nexora - Your Mind, Amplified

**Nexora** is a professional, multi-mode AI assistant designed to streamline workflows for developers, traders, and content creators. Built with a privacy-first approach, Nexora offers a unified interface for complex tasks, supporting both English and Arabic with a full RTL (Right-to-Left) user experience.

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
   Without `QWEN_API_KEY` the server still starts, but `/api/complete`
   returns an error until the key is configured.

---

## 📝 License
No license file is currently present in this repository. Contact the
repository owner before reusing or redistributing this project.
