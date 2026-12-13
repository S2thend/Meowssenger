# 喵呜传书（Meowssenger）

[在线试用喵呜传书（GitHub Pages）](https://s2thend.github.io/Meowssenger/)

喵呜传书是一个 AI 聊天客户端，可以在浏览器中使用，也可以用 Tauri 壳加载同一套界面。接入自己的模型后，你可以带着图片或 PDF 提问，从一条消息分出不同的讨论方向，也可以让模型在对话旁边打开一个能操作的网页或一张带地点和路线的地图。

应用基于 React、TypeScript 和 Vite，构建后可以作为静态网站部署。模型请求和工具调用由浏览器或应用内的 WebView 直接发起。界面支持简体中文和英文，默认跟随浏览器语言，也可以在右上角切换。

下图是同一次路线查询的两个界面。发送起终点坐标后，点击回复中的「打开作品」，即可查看高德地图上的步行路线。

| 在对话中生成路线 | 打开路线作品 |
| --- | --- |
| ![喵呜传书根据起终点坐标生成步行路线，对话中出现「打开作品」按钮](docs/images/route-conversation.jpg) | ![高德地图作品面板展示起点 A 到终点 B 的步行路线](docs/images/amap-walking-route.jpg) |

## 本地运行

准备好 Node.js 和 npm（建议使用 Node.js 24），在仓库根目录执行：

```bash
cd webui
npm ci
npm run dev
```

打开终端输出的本地地址，进入 **设置 → 模型 API**。首次使用默认选中 **DeepSeek 官方**，也可选择 **OpenAI 官方** 或 **OpenRouter**。填入个人 API 密钥，点击共用密钥按钮即可同时启用语音输入和朗读。点击 **测试模型** 仅测试聊天，再点 **保存设置**。也可以选择 **OpenAI 兼容接口** 或 **Anthropic Messages**，填写对应的接口地址、模型 ID 和密钥。自建接口需要允许网页通过 CORS 跨域访问。

## 桌面、Android 和 iOS 共用一个界面

在 `webui/` 里改一次 React 组件，网页和应用下次构建时都会用到。旁边的 `app-shell/` 是 Tauri 2 宿主：开发时用系统 WebView 打开本地 Vite 服务，打包时把同一份 `webui/web-dist/` 嵌入应用。安装后的聊天界面可在离线时打开，模型和远程工具仍需联网。

```text
Meowssenger/
├── webui/
│   ├── src/                    # 各端共用的 React 界面、聊天和工具逻辑
│   └── web-dist/               # Vite 构建产物
└── app-shell/
    ├── package.json            # Tauri CLI 和开发、打包命令
    └── src-tauri/
        ├── tauri.conf.json     # 窗口、前端路径和打包配置
        ├── Cargo.toml
        ├── src/
        │   ├── lib.rs          # 共用的宿主启动逻辑，也是移动端入口
        │   └── main.rs         # 桌面可执行程序入口
        ├── icons/              # 应用图标
        └── gen/                # 运行对应平台的 init 后生成原生工程
            ├── android/        # Android Studio / Gradle
            └── apple/          # Xcode
```

后续按以下约定添加原生功能：

- 桌面专属 Rust 代码放在 `src-tauri/src/desktop/`，用 `#[cfg(desktop)]` 引入。
- Android 和 iOS 共用的 Rust 代码放在 `src-tauri/src/mobile/`。两端有差异时，分别放在该目录的 `android.rs` 和 `ios.rs`，通过 `#[cfg(target_os = "android")]` 和 `#[cfg(target_os = "ios")]` 选择实现。
- 需要直接使用 Kotlin 或 Swift 的功能做成 Tauri 插件，两端向 React 提供同一个接口。
- 只有配置值不同时，在 `tauri.conf.json` 旁添加对应的覆盖文件，例如 `tauri.android.conf.json` 或 `tauri.ios.conf.json`。

目前定位、录音和 MCP 请求都沿用 Web 实现，MCP 跨域提示默认开启。应用内的数据保存在各自 WebView 的存储空间，与 GitHub Pages 上的对话和密钥相互独立。

### 运行桌面壳

先安装 Node.js、npm、Rust 和对应平台的系统依赖。Linux 需要 WebKitGTK 4.1 开发包，Windows 需要 MSVC 构建工具和 WebView2，macOS 需要 Xcode 命令行工具。完整清单见 [Tauri 环境准备](https://v2.tauri.app/start/prerequisites/)。

从仓库根目录执行以下命令。壳会自动启动 Vite，使用独立的开发端口 1420，可以与网页版同时运行。

```bash
npm --prefix webui ci
cd app-shell
npm ci
npm run dev
```

在 `app-shell/` 执行 `npm run build` 会先构建 React，再打包当前桌面平台的应用。默认安装包输出到 `src-tauri/target/release/bundle/`。

### 运行移动壳

在 `app-shell/` 执行对应平台的命令。每个平台首次开发时运行一次 `init`，之后使用 `dev` 在模拟器或已连接的设备上运行。

| 平台 | 准备环境 | 生成原生工程 | 启动调试 |
| --- | --- | --- | --- |
| Android | Android Studio、SDK、NDK、JDK 和 Android Rust targets | `npm run tauri -- android init` | `npm run tauri -- android dev` |
| iOS | macOS、Xcode 和 iOS Rust targets | `npm run tauri -- ios init` | `npm run tauri -- ios dev` |

## 在对话里可以做什么

- **对照不同回答。** 编辑之前的提问或点击「重新生成回复」，可以在同一段对话里切换不同版本。点击「从这里创建分支」，可以沿着选中的回答继续聊。
- **带着材料提问。** 将文本、图片或 PDF 添加到输入框，随问题一起发送。可处理的附件类型取决于所选模型。
- **在聊天中生成图片。** 在「设置 → 模型 API」选 [OpenAI 官方](https://developers.openai.com/api/docs/guides/image-generation/) 或 [OpenRouter](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)，在「图片生成」中勾选共用聊天密钥，选择图片模型和画幅后保存。使用支持工具调用的聊天模型，直接说「画一张横版的水彩猫咪明信片」即可。GPT Image 还可选画质。图片可以点开放大、下载，也会随对话附件一起备份。当前支持文字生成新图，每条回复最多请求一次。生图默认关闭，可能单独计费，测试聊天模型时不会生图。
- **创建交互作品（Artifact）。** 支持工具调用的模型可以创建和更新作品。你可以在面板中预览带 JavaScript 的 HTML、运行 JavaScript 或 Python 片段，也可以在地图上对比多个地点和出行路线。
- **按住说话，听取回复。** 在模型设置下方分别开启「语音输入」和「朗读」。DeepSeek、OpenAI、OpenRouter 均可复用各自的模型密钥，也可分别关闭或单独配置。密钥保存在当前浏览器，请仅在可信设备上使用。三种调用可能分别计费。按住录音、松开转写，文字会进入草稿。DeepSeek 语音输入优先直传 Ogg Opus，其余设备使用 WAV。打开自动朗读后，DeepSeek 会在生成回复时分段接收正文并返回音频，收到即可播放。自定义接口可填写兼容 DeepSeek 协议的 WebSocket 地址；普通 HTTP 朗读接口在回复完成后播放。麦克风需要 HTTPS 或 localhost 环境和浏览器授权。
- **OpenAI 和 OpenRouter 语音。** OpenAI 官方默认用 `gpt-transcribe` 转写，使用短期凭证连接 `gpt-realtime-2.1-mini` 流式朗读，语音措辞可能与原文略有不同。兼容选项 `gpt-4o-mini-tts` [计划于 2027 年 1 月 6 日停用](https://developers.openai.com/api/docs/guides/text-to-speech/)。OpenRouter 默认使用 `openai/gpt-transcribe` 和 Grok Voice，支持切换为 Gemini 朗读及对应音色，按短句分批播放。两者都保留文字对话和原有工具。实际可用模型由账户权限、余额及服务地区决定。
- **语音通话。** 开启「语音输入」和「朗读」并保存，点击发送键旁的电话图标即可连续对话。通话时会自动朗读，无需勾选「自动朗读回复」。浏览器在本地检测人声，每句话单独转写，单次最长两分钟。默认停顿约 240 毫秒会自动发送，勾选「延长停顿」可调到 600 毫秒。使用 DeepSeek 官方时，通话会关闭本轮思考模式，转写期间提前连接朗读服务。点击「预计首音延迟」可查看各阶段耗时。
- **插话和文字续聊。** 默认可开口打断。连续检测到 220 毫秒人声后降低播报音量，达到 360 毫秒后停止本轮文字生成，已生成的语音继续播放。识别出有效插话时才停播并提交原话，单字指令也会转写。播报期间单独的「嗯」「啊」等语气词通常会被忽略，刚读完问句时的「嗯」会保留。拖长的语气词可能触发停止生成，已取消的模型请求无法自动恢复。手动点击「打断」会立即停止生成和播放。外放时若回声引起误打断，可戴耳机，或关闭「开口打断」并使用「打断」按钮。挂断或切到后台会结束通话，尚未转写完成的录音会丢弃。已发送的文字和已生成的回复留在当前分支，可以接着打字。草稿和待发附件会保留，通话录音不会写入聊天记录。
- **智能打断（实验性）。** 在「设置 → 模型 API」保存默认值，或在通话中临时调整。两层默认关闭，可独立开启。「本地检测语音变化」结合最近 480 毫秒内的有效人声、音节间隔和音色变化，减少拖长语气词导致的提前停生成。「自动调用模型复核模糊插话」只对「嗯，行吧」「那个……」等模糊插话额外请求一次当前聊天模型，提交转写、上一句用户发言末尾最多 160 个字符和回复末尾最多 300 个字符，可能产生费用。判断结果不写入对话。确认是附和时继续播报，未说完时再等最多 320 毫秒听取下一段并合并提交。复核超过 450 毫秒或失败时按原话发出。以上时间不包含录音、转写和生成回复的耗时。
- **地图作品。** 显示已有地点和路线无需地图 Key。中国大陆使用高德 GCJ-02 坐标，面板可以切换单点和路线，在高德新窗口中可以同时查看最多 10 个地点。其他地区使用 WGS84 坐标，通过 MapLibre 和 [OpenFreeMap](https://openfreemap.org/) 展示最多 50 个地点和 12 条路线。点击路线可单独查看，再次点击恢复全部。地图需要联网，全球地图还需要 WebGL。
- **自动选择地图服务。** 地点搜索和路线规划默认开启，模型会根据问题和上下文中的实际地点选工具。用中文问东京路线会调用海外工具，用英文问杭州路线会使用已配置的高德。可在 **设置 → 其他工具** 分别关闭。设备定位默认关闭。
- **查海外地点。** 留空 Key 时使用 [Photon 公共服务](https://github.com/komoot/photon#search-demo)，仅适合偶尔查询。例如「找东京塔附近的超市，在地图上标出来」。地点信息来自 OpenStreetMap，距离为直线距离，商户覆盖和数据完整度因地区而异。
- **规划海外路线。** 默认即可免 Key 规划步行、骑行和驾车路线，默认使用 [OSRM](https://routing.openstreetmap.de/about.html)，希望尽量避开高速、收费路段时自动使用 [Valhalla](https://valhalla.github.io/valhalla/start/introduction/)。[Transitous](https://transitous.org/api/) 支持公交起终点查询，按当前时间出发。填写 [Geoapify Key](https://myprojects.geoapify.com/) 后，默认使用 Geoapify 查询地点和路线。也可填自建 MOTIS 服务根地址（不含 /api），优先用于公交。浏览器把地址或坐标发给对应服务商，结果提供给模型。设备定位需另开「当前位置」并授权。轨迹保存在本地会话及备份中。
- **对比与导航。** 例如「在同一张地图上对比这三家酒店到火车站的步行路线」。选中地点或路线后可点击 Apple Maps 或 Google Maps，在外部应用重新规划。预计时间和路线可能不同。手机浏览器中 Google Maps 最多支持三个途经点，超过时仅显示 Apple Maps。
- **公共服务限制。** 免 Key 服务用于非商业、低频、按需查询，不保证可用性。OSRM 与 Valhalla 在同一页面共享每秒一次的限制。发布使用 Valhalla 公共实例的应用时，维护者希望收到 GitHub Discussions 通知。Transitous 要求公开开源代码、保留来源链接和联系方式。自动化、大量用户或高频调用前需与运营方协调，商业用途请改用获许可的服务。
- **用高德查地点。** 在 **设置 → 其他工具 → 高德地点搜索与路线规划** 填写高德 Web 服务 Key 并保存，即可使用中国大陆的实时查询。已有路线配置会自动沿用。可以问「杭州西湖音乐喷泉附近人均 100 元以内、评分至少 4.5 的杭帮菜馆有哪些」「找成都的博物馆」或「比较上海虹桥站附近三家酒店的步行用时」。也能按关键词搜索商场、超市、公园、药店、停车场等地点。展开对话里的高德地点列表即可查看单个地点和步行路线，点击「在地图上查看」可在高德地图中对比所有候选地点。
- **搜索附近。** 另行启用「当前位置」并授予浏览器定位权限后，可以直接问「附近一公里内现在还开门的超市有哪些」。浏览器将设备坐标发给高德转换，搜索中心和地点结果会提供给聊天模型。关闭定位仍可指定城市、地标或地址。每次按页筛选至多 25 个候选，默认展示 5 个。营业状态根据高德当日时段推算，按营业、评分或人均筛选时会排除对应信息不明的地点。人均仅供参考，酒店房价、景点票价和库存需另行确认。
- **比较高德出行路线。** 可以问「从北京站到北京西站，坐公共交通和开车各需要多久？公共交通优先少换乘」。浏览器直接向高德查询，模型根据返回的路线作答。地点搜索返回直线距离，要求比较步行用时会额外查询前 3 个候选的步行路线。
- **调用 MCP 工具。** 内置时钟可以直接试用。在 **设置 → MCP 服务** 中还可以添加浏览器可访问的 Streamable HTTP 或 SSE 服务。

想试试作品面板，可以把这句话发给模型：

> 请创建一个 HTML 作品，做一个有「加一」和「归零」按钮的计数器，把样式和 JavaScript 都写在页面里，并在作品面板中打开。

## 项目与历史对话

在侧栏点击 **新建项目**，填写名称，还可以添加项目指令和文件。打开项目后，在上方输入框发送消息即可开始新对话。点击顶部的项目名可回到项目首页。点击对话旁的移动图标，或在 **管理** 中批量移动对话。删除项目会删除它的指令和共享文件，对话及各条分支会回到最近对话。

- **手动查找。** 在侧栏点击 **搜索对话** 或按 `Ctrl / ⌘ + K`。可按标题和消息正文在全部对话、未归入项目的对话或指定项目中搜索。点击结果跳到相应分支并标出消息。搜索在浏览器本地完成。
- **让助手回顾。** 例如「找一下我们之前聊京都的那次对话，预算是多少？」支持工具调用的聊天模型可以按关键词查找相关片段，再分页读取原文。项目内只检索本项目中的其他对话，普通对话只检索未归入项目的对话。临时对话没有检索工具。此功能默认开启，可在 **设置 → 其他工具 → 历史对话检索** 关闭。
- **发送与保存。** 当前模型会收到检索命中的片段、按需读取的文字及本项目的共享指令和文件。项目文件随项目内的每次聊天请求发送，可能增加费用。检索工具不读取附件内容、工具输出或思考过程。工具取回的原文不会作为工具记录保存，助手在回答中引用的内容会正常保留。对话备份不包含项目归属、项目指令和项目共享文件。

## 数据存放在哪里

普通对话的消息、分支和附件保存在当前站点的 IndexedDB 中。模型设置、API 密钥和 MCP 配置保存在该站点的 localStorage 中。发送消息、转写录音或朗读回复时，相应内容会直接发给你配置的服务。

临时对话仅保留在当前标签页，需要留存时请在离开或刷新前点击「导出对话」。

### 如何备份和恢复对话

在侧栏的 **最近对话 → 管理** 中勾选对话，选择格式后点击 **导出所选**。单个对话默认导出 JSON，多个对话默认打包成 ZIP。两种备份都会保留全部分支和上次打开的位置。也可以将单个对话导出为 ZIP，方便单独取出附件。

- **包含附件** 默认开启。JSON 内嵌附件内容，ZIP 将附件放在包内的 `attachments/` 目录，相同内容只存一份。备份使用对话中保存的内容，原文件移动、删除或远程上传记录过期都不影响恢复。普通网页链接依然指向原网站。
- 取消 **包含附件** 后只保留文件名等信息。恢复后会标记「未包含附件」，续聊时不会上传这些文件。正文和工具记录中已经引用的内容仍会保留。
- **Markdown** 仅供阅读，导出每个对话当前选中的分支。多选或包含实际附件时会生成 ZIP，解压后请保留目录结构。

点击 **导入文件** 选择一份或多份 JSON、ZIP 备份，无需解压。勾选要恢复的对话，同一 ID 的对话默认跳过，也可导入为新对话或确认覆盖。若选中的对话损坏，或应有的附件缺失、校验不符，本次不会写入任何对话。可取消勾选受影响的对话后重试。

备份在本地生成，不包含设置中的密钥、MCP 配置或远程文件缓存。备份未加密，可能包含敏感消息、推理内容和工具结果，请妥善保管。

## 构建与部署

在 `webui/` 目录中运行 `npm run build`，将生成的 `web-dist/` 目录部署到静态网站服务器即可。运行 `npm run preview` 可以在本地预览构建产物。开发命令和连接配置详见 [Web UI 说明](webui/README.md)。

MCP 设置页默认显示跨域访问提醒。Android 或 Tauri 等宿主可以在构建前设置环境变量 `VITE_SHOW_MCP_CORS_WARNING=false` 隐藏这条提示，也可以将该变量写入 `webui/.env`。更改后需要重启开发服务或重新构建。这个开关仅控制界面显示。

### GitHub Pages 在线试用

线上地址为 [喵呜传书在线试用](https://s2thend.github.io/Meowssenger/)。推送到 `nightly` 的 Web UI 或部署配置变更会触发 [GitHub Pages 工作流](.github/workflows/pages.yml)。首次部署时，在仓库的 **Settings → Pages → Build and deployment** 中将 **Source** 设为 **GitHub Actions**。也可以手动发布。工作流进入默认分支后，打开 **Actions → Deploy web UI to GitHub Pages → Run workflow**，选择要发布的版本所在分支。部署成功后，工作流会显示试用链接。

访客打开网页后，进入 **设置 → 模型 API** 填写自己的密钥即可聊天。模型密钥由访客的浏览器保存。使用独立模型服务或 MCP 服务时，服务端需要允许 Pages 站点的 HTTPS 来源跨域访问。

### 从 main 发布应用

[应用打包工作流](.github/workflows/release.yml) 在推送 `main` 后运行。也可从 Actions 的 **Package Meowssenger** 手动选择分支。手动构建非 `main` 分支只提供测试产物。网页仍由 `nightly` 独立部署。

1. 在开发分支运行 `node app-shell/scripts/version.mjs 0.29.0`（示例），同步壳工程 npm、Cargo 和 Tauri 版本。直接运行 `node app-shell/scripts/version.mjs` 可以校验版本并查看标签。首版 [v0.28.0](docs/releases/v0.28.0.md) 记录了 28 项功能基线。以后增加独立功能时递增次版本号并将修订号归零，仅修复时递增修订号。在 `docs/releases/v版本号.md` 中添加本次说明。
2. 提交改动，将要发版的提交合入 `main`。工作流先检查版本、代码和测试，再并行构建 Android ARM64 APK、Linux x64 DEB 和 AppImage、Windows x64 NSIS 安装包、macOS 通用 DMG（Intel 和 Apple 芯片）。可在 Actions 的 Artifacts 中下载各端产物，保留 14 天。
3. 四端全部通过后，工作流为新版本创建指向这次 `main` 提交的 GitHub Release 草稿，附带安装包和 `SHA256SUMS.txt`。先检查签名和真机运行情况，再从 Releases 发布草稿。已有同名标签或 Release 时只保留本次 Actions 产物，不覆盖旧版。新标签在发布草稿时生效。

**签名和更新**

- Android 的正式签名使用 GitHub Actions 仓库 Secrets 中的 `ANDROID_KEYSTORE_BASE64`（密钥库文件的 Base64）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`，以及可选的 `ANDROID_KEY_PASSWORD`（默认与密钥库同密码）。保留原始密钥库的安全备份。仅签名步骤读取这些值。未配置时生成一次性签名的 `-test.apk`，仅供测试，无法用下次构建直接覆盖安装。卸载前请先导出对话并另存项目资料。配置不完整时签名步骤会报错。
- Windows 安装包未签署 Authenticode。macOS 使用 ad-hoc 签名，未使用 Apple Developer ID 或公证。操作系统可能提示发布者未验证。
- 原生应用与网页版各自保存数据。Android 工程在 CI 中自动初始化，声明录音和前台定位权限。手动初始化后可在 `app-shell` 运行 `node scripts/android-manifest.mjs` 应用相同声明。运行时权限和设备 WebView 支持仍需在目标设备上验证。

## 开源许可

喵呜传书采用 [Apache License 2.0](LICENSE)，版权信息见 [NOTICE](NOTICE)。第三方组件保留各自的许可，浏览器端的 [Pi 组件](webui/src/chat/pi/NOTICE.md) 使用 MIT 许可证。
