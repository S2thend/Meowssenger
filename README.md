# 喵呜传书（Meowssenger）

[在线试用喵呜传书（GitHub Pages）](https://s2thend.github.io/Meowssenger/)

喵呜传书是一个在浏览器里运行的 AI 聊天客户端。接入自己的模型后，你可以带着图片或 PDF 提问，从一条消息分出不同的讨论方向，也可以让模型在对话旁边打开一个能操作的网页或一张高德路线图。

应用基于 React、TypeScript 和 Vite，构建后可以作为静态网站部署。模型请求和工具调用由当前浏览器标签页发起。界面支持简体中文和英文，默认跟随浏览器语言，也可以在右上角切换。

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

打开终端输出的本地地址，进入 **设置 → 模型 API**。首次使用默认选中 **DeepSeek 官方**，填入 API 密钥后点击 **测试模型**，再点 **保存设置**。也可以选择 **OpenAI 兼容接口** 或 **Anthropic Messages**，填写对应的接口地址、模型 ID 和密钥。自建接口需要允许网页通过 CORS 跨域访问。

## 在对话里可以做什么

- **对照不同回答。** 编辑之前的提问或点击「重新生成回复」，可以在同一段对话里切换不同版本。点击「从这里创建分支」，可以沿着选中的回答继续聊。
- **带着材料提问。** 将文本、图片或 PDF 添加到输入框，随问题一起发送。可处理的附件类型取决于所选模型。
- **创建交互作品（Artifact）。** 支持工具调用的模型可以创建和更新作品。你可以在面板中预览带 JavaScript 的 HTML、运行 JavaScript 或 Python 片段，也可以用 GCJ-02 起终点坐标展示高德路线。
- **按住说话，听取回复。** 在模型设置下方分别开启「语音输入」和「朗读」。选择 DeepSeek 官方时，两者都可以复用模型密钥，也可以单独配置。按住录音、松开转写，文字会进入草稿。朗读可手动播放，也可设置为在回复正常结束后自动播放。麦克风需要 HTTPS 或 localhost 环境和浏览器授权。
- **比较高德出行路线。** 在 **设置 → 其他工具** 启用高德路线规划，填写自己的高德 Web 服务 Key 并保存。可以问「从北京站到北京西站，坐公共交通和开车各需要多久？公共交通优先少换乘」。浏览器直接向高德查询，模型根据返回的路线作答。
- **调用 MCP 工具。** 内置时钟可以直接试用。在 **设置 → MCP 服务** 中还可以添加浏览器可访问的 Streamable HTTP 或 SSE 服务。

想试试作品面板，可以把这句话发给模型：

> 请创建一个 HTML 作品，做一个有「加一」和「归零」按钮的计数器，把样式和 JavaScript 都写在页面里，并在作品面板中打开。

## 数据存放在哪里

普通对话的消息、分支和附件保存在当前站点的 IndexedDB 中。模型设置、API 密钥和 MCP 配置保存在该站点的 localStorage 中。发送消息、转写录音或朗读回复时，相应内容会直接发给你配置的服务。

临时对话仅保留在当前标签页，需要留存时可在离开或刷新前导出为 JSON。

## 构建与部署

在 `webui/` 目录中运行 `npm run build`，将生成的 `web-dist/` 目录部署到静态网站服务器即可。运行 `npm run preview` 可以在本地预览构建产物。开发命令和连接配置详见 [Web UI 说明](webui/README.md)。

MCP 设置页默认显示跨域访问提醒。Android 或 Tauri 等宿主可以在构建前设置环境变量 `VITE_SHOW_MCP_CORS_WARNING=false` 隐藏这条提示，也可以将该变量写入 `webui/.env`。更改后需要重启开发服务或重新构建。这个开关仅控制界面显示。

### GitHub Pages 在线试用

线上地址为 [喵呜传书在线试用](https://s2thend.github.io/Meowssenger/)。推送到 `nightly` 的 Web UI 或部署配置变更会触发 [GitHub Pages 工作流](.github/workflows/pages.yml)。首次部署时，在仓库的 **Settings → Pages → Build and deployment** 中将 **Source** 设为 **GitHub Actions**。也可以手动发布。工作流进入默认分支后，打开 **Actions → Deploy web UI to GitHub Pages → Run workflow**，选择要发布的版本所在分支。部署成功后，工作流会显示试用链接。

访客打开网页后，进入 **设置 → 模型 API** 填写自己的密钥即可聊天。模型密钥由访客的浏览器保存。使用独立模型服务或 MCP 服务时，服务端需要允许 Pages 站点的 HTTPS 来源跨域访问。

项目许可见 [LICENSE](LICENSE)。浏览器端使用的 Pi 组件另有[来源及许可说明](webui/src/chat/pi/NOTICE.md)。
