# Meowssenger Web UI

Run `npm ci` and `npm run dev` for development. `npm run build` creates the static site in `web-dist/`. Serve those files over HTTP or HTTPS. The page includes Pi's agent loop, the model transports and the MCP client.

In **Settings → Model API**, select OpenAI-compatible Chat Completions or Anthropic Messages. Enter the model ID, API base URL and optional key. **Test model** sends a short prompt directly from the browser. **Save model** applies the settings to subsequent chat turns.

In **Settings → MCP servers**, add a Streamable HTTP or SSE endpoint, or paste a compatible `mcpServers` object in **Edit JSON**. Apply edits, then test or save the list. The built-in MCP clock runs in the page. A stdio-only server needs to offer a browser-accessible HTTP endpoint before it can be used here. Cross-origin endpoints must allow the page's origin and headers through CORS. For session-based Streamable HTTP, expose the `Mcp-Session-Id` response header.

Model settings, API keys and MCP configuration are stored in this site's localStorage. If the browser refuses persistent storage, the settings remain usable for the current tab. Clearing site data clears saved settings. Chat history and attachments use IndexedDB.
