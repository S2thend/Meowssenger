# Meowssenger Web UI

Run `npm ci` and `npm run dev` for development. `npm run build` creates the static site in `web-dist/`. Serve those files over HTTP or HTTPS. The page includes Pi's agent loop, the model transports and the MCP client.

The interface follows the browser language. Choose your name in the sidebar to switch between English and 简体中文 or change the theme. The Chinese product name is 喵呜传书. This preference is stored in the browser.

Choose **Try it first** to explore a sample invitation without an API key. Its three replies, edits and comparisons are local. **Connect model → Test and save** sends a short test to the chosen provider and may incur a charge. **Save without testing** skips that request. Your text and attachments stay in memory per chat while switching settings, models and saved chats. They clear on reload, account switch or leaving a temporary chat. Starters fill an empty draft and wait for Send.

Use the cat selector for the current conversation. Huajuan helps with writing, Momo with analysis and Tiaotiao with ideas. Text and calls use one selected persona throughout each reply, including follow-up requests after tools run. The current branch remembers its last responding cat. Use **Manage prompts…** or **Settings → System prompts** to set the default for new chats and edit, restore or add prompts. Earlier replies keep their bylines. To change how the assistant introduces itself, include the desired name in the prompt text.

New chats start in single-cat mode, with the full persona in the system prompt. For a group, click **@** or type `@` into an empty composer and choose a speaker. Only the selected cat replies when you send. Click **@** beside an earlier byline to call on that cat again. Pasted text, file contents and model output cannot switch speakers. Use **Switch to single cat** to leave group mode. Each saved branch remembers its mode.

In **Settings → System prompts**, **Group rules** shows the read-only routing instructions. **Additional instructions** are editable preferences for this user's text and voice chats in both modes. Clear and save to remove them. The chat provider receives these preferences. Group requests include historical speaker names and the current cat’s profile with the latest question. Earlier profile cards, local IDs and avatars stay out of the request. Keep credentials out of prompts.

**Ask another cat** can request an independent answer from the original question or draft a review of the selected answer. **Compare** shows the saved versions side by side. Select **Continue with this version** to branch without erasing later turns. Earlier replies can still influence style. **Only this question** starts with the original question and its attachments, excluding older history, project data and history tools for that branch. It is also available when switching cats before sending a new message. See the [design notes and cache behavior](../docs/design.md).

Open **My works** in the sidebar for saved pages, runnable programs, maps, generated pictures and bookmarked answers. Select a version to return to its source branch. Deleting the source chat also deletes these works. Bookmarked examples are stored separately per user and excluded from settings transfers and chat backups.

In **Settings → Model API**, choose **DeepSeek Official** (default), **OpenAI Official** or **OpenRouter**. Enter your personal key. To enable calls, expand **Voice input and playback**, click **Use one … key for chat and voice**, then **Save settings**. Open **Advanced settings** to edit the preset model ID or click the model name in the composer to switch models across this user's chats. OpenAI-compatible Chat Completions and Anthropic Messages are available with custom URLs.

| Preset | Default chat | Transcription | Read aloud |
| --- | --- | --- | --- |
| DeepSeek | `deepseek-flash` | DeepSeek ASR | DeepSeek TTS |
| OpenAI | `gpt-5.4-mini` | `gpt-transcribe` | `gpt-realtime-2.1-mini` |
| OpenRouter | `openai/gpt-5.4-mini` | `openai/gpt-transcribe` | `x-ai/grok-voice-tts-1.0` |

Each voice feature can also be disabled or configured separately. The shared key is sent only to the selected preset's fixed endpoints. Changing providers clears the key when the endpoint changes. Use a trusted device and your own restricted key. Chat, transcription and speech may each incur charges. A shared key does not guarantee access to every model.

OpenAI Realtime uses a short-lived credential for the WebSocket. It receives visible reply text in phrases and streams AI-generated audio that may differ from the written wording. The optional `gpt-4o-mini-tts` Speech API model is [scheduled to shut down January 6, 2027](https://developers.openai.com/api/docs/guides/text-to-speech/). OpenRouter offers alternative transcription models and Gemini Flash TTS. Each synthesized phrase plays after its audio has downloaded. No speech request automatically falls back to another provider.

Voice input requires HTTPS or localhost and microphone permission. Hold to record, release to transcribe, or slide up to cancel. DeepSeek accepts up to two minutes per hold. The browser uploads native Ogg Opus when available. Other browsers capture 16 kHz mono PCM during recording or convert to WAV on release. For other transcription providers, enter an OpenAI-compatible endpoint and model ID.

DeepSeek Official streams reply text over WebSocket and plays incoming PCM frames as the model writes. A separate DeepSeek-compatible WebSocket endpoint also supports streaming. Custom HTTP TTS endpoints receive completed replies. Choose Stella or Tide and click **Read aloud** on an assistant reply. Enable **Automatically read replies aloud** for hands-free playback of new answers. Click **Stop reading** to interrupt playback.

### Image generation

Under **Settings → Model API**, select [OpenAI Official](https://developers.openai.com/api/docs/guides/image-generation/) or [OpenRouter](https://openrouter.ai/docs/guides/overview/multimodal/image-generation). Enable **Image generation** to reuse the chat key, choose a model and aspect ratio, and save. GPT Image models also offer quality controls. Use a chat model that supports tools and ask for a new image, such as “Draw a landscape watercolor postcard of a cat.” Click the picture to enlarge it or download it. Include attachments when backing up chats to keep the images.

Generation is off by default and can incur separate charges. The app makes at most one text-to-image request per reply. **Test model** skips generation. Generated image bytes stay with the chat attachment and are excluded from subsequent model requests.

### Voice calls

Click the phone beside Send to set up voice input and playback. Save both and click the phone again to call. Open **Call options and timing** for pause, interruption and latency details. Calls use the current conversation branch and read replies even when automatic reading is off. Hang up to continue typing. Your draft and attachments stay separate from voice turns. Hiding the page ends the call.

The browser uses Web Audio to detect speech, reduce speaker echo and retain the start of short utterances. It uploads one 16 kHz mono WAV per utterance to the configured transcription endpoint, up to two minutes each. Only text is added to chat history. **Interrupt by speaking** is on by default. During replies, 220 ms of continuous speech lowers playback volume. At 360 ms the chat stops generating text and lets queued speech play. The call stops that audio and sends the unedited transcript once it recognizes a meaningful interruption, including a one-syllable command. Filler-only overlaps such as “um” are ignored. A drawn-out filler can still stop text generation, which cannot resume automatically. The manual **Interrupt** button stops both immediately. If speaker leakage causes unwanted interruptions, try headphones or turn off this option and use **Interrupt**. **Allow longer pauses** changes the silence threshold from 240 to 600 ms.

**Smart interruption (experimental)** has two independent opt-ins under **Settings → Model API**. The same options in the call apply only for that call.

- Local detection uses the last 480 ms of echo-filtered audio. It looks for at least 360 ms of voicing and a spectral change across syllables, or a change during at least 600 ms of continuous speech. This changes only early cancellation of text generation. Short commands still reach transcription.
- Automatic review sends only ambiguous overlaps to the current chat model. This extra request may incur charges. It includes the transcript and up to 160 characters of the previous user turn and 300 of the assistant reply. It has no tools and no history entry. Clear commands go directly to chat. A listening sound leaves playback intact. An incomplete phrase gets up to 320 ms for the next utterance to start. The two transcripts are then submitted together. A timeout after 450 ms or an invalid decision passes the transcript to chat. Timing displays include review and waiting separately from the main reply.

Calls using DeepSeek Official disable thinking for the call turn and connect to streaming TTS during transcription. Expand the estimated time to first audio to see the pause, transcription, first text and playback timings. The estimate uses the browser's playback clock and available latency estimates. It cannot measure the exact instant sound reaches your ears.

In **Settings → MCP servers**, add a Streamable HTTP or SSE endpoint, or paste a compatible `mcpServers` object in **Edit JSON**. Apply edits, then test or save the list. The built-in MCP clock runs in the page. A stdio-only server needs to offer a browser-accessible HTTP endpoint before it can be used here. Cross-origin endpoints must allow the page's origin and headers through CORS. For session-based Streamable HTTP, expose the `Mcp-Session-Id` response header.

## Local users and password protection

On first launch, version 1.0 migrates the previous chats, projects, attachments and preferences into **Default user**. Back up important chats and keep separate copies of project files and credentials before upgrading. If an old tab blocks the upgrade, close it and retry. Older builds cannot read the upgraded database.

- A single passwordless default user enters chat directly. Choose the name in the sidebar, then **Switch or create user → Create user** to add a separate user. Multiple users share a chooser at startup.
- Set a local avatar and introduction at creation or in **Edit profile and password**. The app crops the photo to a square thumbnail locally. The introduction appears only in the signed-in profile and stays in that user’s preferences. It is never added to model requests.
- **Password hint** is optional. The name, avatar and hint are visible before unlocking. Keep private details out of the hint. Changing a password clears the previous hint unless you provide a new one. Removing a password clears the hint.
- Choose **Edit profile and password → Set password** to encrypt an existing user. Use a strong, unique password. There is no password recovery service. Use the lock beside the user name before leaving a shared device. Reloading requires a fresh unlock. Changing or removing an existing password requires the current password.
- Each user has separate chats, projects, files, PDF references, search results, imports, exports, API keys, model and voice settings, MCP headers, tool preferences, language and theme.
- To delete any user, including the default, unlock the account and open **Settings → Manage local user → Delete user and all records**. Type the displayed user name, enter the current password if set, then choose **Delete permanently**. This removes all that user’s local data and keys, leaving other users, previously exported copies and provider records unchanged. If the default user is missing, choose **Recreate passwordless default user** in the picker to start fresh. Deleted data cannot be recovered.
- IndexedDB storage belongs to this site or app installation. Clearing site data removes all local users. If storage is blocked, temporary chat can keep settings in memory for the tab. There is no cross-device sync.
- Passwordless data is stored in plaintext and anyone using the browser can access it. Protect the default user before sharing a device. User names, protection status, IDs and index relationships remain visible. Password protection does not cover unlocked sessions, compromised devices, exported files, or data sent to configured services.

Password protection requires Web Crypto in a secure context such as HTTPS or localhost. A random 256-bit data key is wrapped with a password-derived key using PBKDF2-HMAC-SHA256 with a random 16-byte salt and [600,000 iterations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2). Each encrypted record uses [AES-GCM with a fresh 96-bit nonce](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) and authenticates the user, store and record ID. Password changes rewrap the data key. Enabling or removing protection converts content and settings in a single transaction.

## Copy or transfer settings

After unlocking, choose **Copy or transfer settings** in Settings or the sidebar user menu. Save your edits first. Both options include the model, additional instructions, cat profiles and default selection, voice, images, tools, API keys, MCP headers, language and theme. Chats, projects, attachments, upload references, profile details, passwords and hints stay with their owner.

- **Create user with these settings** copies saved preferences locally without touching the clipboard. Choose a separate name and optional new password. The new user starts with empty chats and projects. Later changes are independent. Identical provider keys still share the same provider account and quota.
- **Export to clipboard** copies encrypted text and displays a separate transfer code. Keep them apart. Anyone with both can recover the API keys. Unlock the destination user, choose **Import from clipboard**, enter the code and review service origins and permissions before confirming. Manual copy and paste are available if clipboard access is blocked. Web encryption requires HTTPS or localhost.
- Import replaces the destination’s full configuration, including defaults and unsaved settings edits. It preserves the destination’s profile and data. Only import trusted settings. Enabled MCP services can connect immediately. Set a password to protect imported API keys on disk.

## Projects and history search

Choose **New project** in the sidebar. Add optional instructions and files, then send a message on the project page to start a chat. Use the project name in the top bar to return. Move chats individually or in bulk under **Manage**. Deleting a project removes its instructions and shared files and returns its conversations and branches to **Recent chats**.

Use **Search chats** or `Ctrl / Cmd + K` to find titles and messages locally. Choose all chats, unfiled chats or one project. Select a match to open its branch and highlight the message.

A tool-capable model can search other chats in the same project on request, or only unfiled chats outside projects. Temporary and isolated chats have no history tools. Disable this default under **Settings → Other tools → Chat history search**. Matching excerpts and requested pages of conversation text go to the model. The tools exclude attachments, reasoning and tool outputs. Raw retrieval results expire after the reply, though quotations in the answer remain. Project chat requests include shared files and instructions unless the branch uses **Only this question**. These files can increase costs. Chat backups exclude project membership, shared files and project instructions.

## Chat backups

Use **Recent chats → Manage** to select chats, export them or import JSON and ZIP backups. A single chat defaults to a self-contained JSON file. ZIP backups contain `manifest.json`, one JSON file per chat in `conversations/`, and SHA-256-addressed files in `attachments/`. Both preserve all branches, speaker IDs and bylines, group and isolation flags, and bookmarks. Clear **Include attachments** to keep only file metadata. Markdown exports show bylines and mentions for the active branch and are for reading only.

Import previews use the ZIP manifest. The app checks selected trees and file hashes before writing the batch in one IndexedDB transaction. Existing IDs are skipped by default. You can choose copies or confirm replacement. The app assigns new local attachment IDs and never restores provider upload handles. A backup is unencrypted and may include sensitive chat and tool content.

## 内置工具插件

「其他工具」中的每个插件放在 `src/plugins/<id>/`。插件入口声明名称、设置字段和 `createTools`，并在 `src/plugins/index.ts` 的 `plugins` 列表注册。设置页根据声明生成表单，发送聊天消息时加载已启用插件的工具。插件 ID 和字段名用于本地存储，修改时需兼容已有配置。高德插件位于 `src/plugins/amap/`。
