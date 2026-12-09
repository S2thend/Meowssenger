# Meowssenger Web UI

Run `npm ci` and `npm run dev` for development. `npm run build` creates the static site in `web-dist/`. Serve those files over HTTP or HTTPS. The page includes Pi's agent loop, the model transports and the MCP client.

The interface follows the browser language. Use the language selector in the top bar to choose English or 简体中文. The Chinese product name is 喵呜传书. This preference is stored in the browser.

In **Settings → Model API**, select OpenAI-compatible Chat Completions, Anthropic Messages or **DeepSeek Official**. New installations default to DeepSeek Official. The official preset supplies the endpoint and an editable `deepseek-flash` model ID. Enter the model key once. **Test model** sends a short prompt.

Scroll down to **Voice input** and **Read aloud**. Each has its own connection setting. Choose **Off**, reuse the official DeepSeek model key, or configure a separate endpoint and key. **Save settings** applies the whole page. Switching a connection off preserves its separate credentials.

Voice input requires HTTPS or localhost and microphone permission. Hold to record, release to transcribe, or slide up to cancel. DeepSeek accepts up to two minutes per hold. The browser uploads native Ogg Opus when available. Other browsers capture 16 kHz mono PCM during recording or convert to WAV on release. For other transcription providers, enter an OpenAI-compatible endpoint and model ID.

DeepSeek Official streams reply text over WebSocket and plays incoming PCM frames as the model writes. A separate DeepSeek-compatible WebSocket endpoint also supports streaming. Custom HTTP TTS endpoints receive completed replies. Choose Stella or Tide and click **Read aloud** on an assistant reply. Enable **Automatically read replies aloud** for hands-free playback of new answers. Click **Stop reading** to interrupt playback.

In **Settings → MCP servers**, add a Streamable HTTP or SSE endpoint, or paste a compatible `mcpServers` object in **Edit JSON**. Apply edits, then test or save the list. The built-in MCP clock runs in the page. A stdio-only server needs to offer a browser-accessible HTTP endpoint before it can be used here. Cross-origin endpoints must allow the page's origin and headers through CORS. For session-based Streamable HTTP, expose the `Mcp-Session-Id` response header.

Model and voice settings, API keys and MCP configuration are stored in this site's localStorage. If the browser refuses persistent storage, the settings remain usable for the current tab. Clearing site data clears saved settings. Chat history and attachments use IndexedDB.

## 内置工具插件

「其他工具」中的每个插件放在 `src/plugins/<id>/`。插件入口声明名称、设置字段和 `createTools`，并在 `src/plugins/index.ts` 的 `plugins` 列表注册。设置页根据声明生成表单，发送聊天消息时加载已启用插件的工具。插件 ID 和字段名用于本地存储，修改时需兼容已有配置。高德插件位于 `src/plugins/amap/`。
