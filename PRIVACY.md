# Representer 隐私政策 / Privacy Policy

最后更新 / Last updated: 2026-12-30

## 中文

Representer 是一个开源 Chrome 扩展，用于对你正在浏览的网页或公开 PDF 生成 AI 总结、思维导图大纲并继续对话。我们重视你的隐私，**Representer 的开发者不运营任何服务器，也不收集、存储或接收你的任何数据。**

### 处理哪些数据
- **网页内容（默认仅当前页）**：默认情况下，只有在你主动打开 Representer 浮层（快捷键或工具栏图标）时，Representer 才会提取当前网页的标题、网址和正文。如果你使用 Skill 的 `{{selection}}` 占位符，还会用到你在页面上选中的文字。
- **PDF 内容**：只有在你于 PDF 标签页点击工具栏或使用同一快捷键打开侧栏时，才会处理该已授权文档（不会在后台扫描其他 PDF）。打开侧栏后会在本地读取该文档，并像普通网页浮层一样用你配置的模型自动生成 Overview。提取的文本层和页面目录会发送到你配置的 API；在模型支持视觉时，还可以按需发送部分页面的渲染图（可选，单次运行有页数上限，不会一次打包全部页面）。若模型不接受图片，请求会明确失败，不会静默改走纯文本。你可以取消或重试。
- **公网联网搜索与公开链接抓取（追问默认支持）**：在追问中需要补充当前页之外的信息时，模型可以调用 `fetch_public_url` 读取公开网页；如果你配置了可选的搜索服务，模型也可以调用 `web_search` 向该服务发起搜索。所有公网请求均严格不携带浏览器 Cookie 或登录凭据（`credentials: 'omit'`），并拒绝访问本地回环及内网保留地址。
- **显式 `@Tab` 多标签页上下文（可选，仅限你选中的标签页）**：只有在你在对话中主动输入 `@` 或点击 `@` 按钮并明确选中当前窗口中的其他网页标签页时，Representer 才会读取你勾选的那些标签页的标题、网址和正文作为当次对话的补充上下文。模型无法自行枚举或读取你未勾选的标签页，扩展也不申请 `history` 或 `cookies` 权限。
- **你输入的内容**：对话消息和 Skill 提示词。
- **设置**：你填写的 API Base URL、API Key、模型名称、可选的搜索服务配置（Tavily / Brave Search / SearXNG），以及 Skills、浮层宽度等偏好。

### 数据发送到哪里
- Representer 采用 **BYOK（自带密钥）** 模式。生成总结或回答时，上述网页内容、你显式附加的 `@Tab` 内容、打开已授权 PDF 侧栏后提取的文本（以及按需页面渲染图）和对话内容**只会直接发送到你在设置页配置的 API 地址**（例如 OpenAI、OpenRouter 或你本机的 Ollama），并附带你的 API Key 用于鉴权。
- 追问中，如果你在设置页配置了搜索服务（如 Tavily、Brave Search 或自建 SearXNG），模型可能按需将搜索查询词直接发送到该服务；未配置搜索服务时不会发起联网搜索。`fetch_public_url` 会直接向目标公开网页发起请求。这两类请求均不携带 Cookie 或登录凭据（`credentials: 'omit'`）。
- 这些数据由你选择的服务商按其隐私政策处理。Representer 的开发者无法访问这些请求。
- 未填写 API Key 时，不会向你配置的模型接口发出请求。打开已授权的 PDF 侧栏仍会在本地抓取该公开文档（不携带登录凭据、不跟随重定向）。
- Representer 不包含任何统计、分析、广告或追踪代码，也不会加载远程代码。

### 本地存储
设置、API Key（含可选搜索服务 Key）、总结缓存（24 小时内有效，网页与 PDF 使用不同的缓存命名空间）、对话记录（含外部来源引用）、概览历史和 Skills 均保存在你浏览器的 `chrome.storage.local` 中，仅存在于你的设备上。原始 PDF 字节只为已授权的视觉会话留在内存中，不写入存储。短期 PDF 授权记录（URL、标签号、随机标识和时间，不含 PDF 文本或字节）可写在 `chrome.storage.session` 中，浏览器会话结束即清除。你可以在扩展中点击「重新总结」清除单个页面的缓存和对话，或通过卸载扩展删除全部数据。

### 数据共享与出售
我们不出售、不出租、不与任何第三方共享你的数据。数据不会用于广告、信用评估或与扩展单一用途无关的任何目的。

### 儿童隐私
Representer 不面向 13 岁以下儿童，也不会有意收集儿童信息。

### 变更与联系
本政策如有变更，将更新于本页面。如有疑问，请在 GitHub 提交 Issue：https://github.com/Yaphet2015/Representer/issues

## English

Representer is an open-source Chrome extension that creates AI summaries, mind-map outlines and follow-up chat for the webpage or public PDF you are viewing. **The developers of Representer do not operate any server and do not collect, store or receive any of your data.**

### Data processed
- **Page content (current page only by default)**: by default, only when you open the Representer overlay (keyboard shortcut or toolbar icon), Representer reads the current page's title, URL and main text, plus your selected text if a Skill uses the `{{selection}}` placeholder.
- **PDF content**: only when you open the side panel on a PDF tab (toolbar or the same shortcut; other PDFs are not scanned in the background). The sidebar then reads that authorized document locally and starts an Overview with your configured model, like the webpage overlay. The extracted text layer and page catalog are sent to your configured API; when the model accepts images, rendered page images may also be sent on demand (optional, with a per-run page cap; pages are not all packed into one request). If the model does not accept images, the request fails clearly; there is no silent text-only fallback. You can cancel or retry.
- **Public web search & public URL fetch (available by default in follow-up chat)**: when answering a follow-up question requires information beyond the current page, the model may call `fetch_public_url` to read public webpages. If you have configured an optional search provider, it may also call `web_search` to query that provider. Every public web request strictly omits browser cookies and credentials (`credentials: 'omit'`), and private/local/loopback addresses are blocked.
- **Explicit `@Tab` multi-tab context (opt-in, selected tabs only)**: only when you type `@` or click the `@` button in chat and explicitly choose open tabs in the current window does Representer read those specific tabs' title, URL and readable text for that turn. The model cannot enumerate or read unselected tabs, and the extension does not request `history` or `cookies` permissions.
- **Your input**: chat messages and Skill prompts.
- **Settings**: the API base URL, API key and model you enter, optional search provider settings (Tavily / Brave Search / SearXNG), plus Skills and UI preferences.

### Where data goes
- Representer is **BYOK (bring your own key)**. To generate a summary or answer, page content, any explicitly attached `@Tab` content, PDF text extracted after you open an authorized sidebar (and on-demand rendered page images) and chat messages are sent **only, and directly, to the API endpoint you configure** (e.g. OpenAI, OpenRouter, or a local Ollama server), together with your API key for authentication.
- During follow-up chat, if you configured a search provider (Tavily, Brave Search, or your SearXNG instance), the model may send search queries directly to that provider when needed; no web searches are made when no search provider is configured. `fetch_public_url` requests the target public URL directly. Both types of requests omit cookies and credentials (`credentials: 'omit'`).
- Those providers process the data under their own privacy policies; Representer's developers have no access to these requests.
- When no API key is set, no requests are made to your configured model API. Opening an authorized PDF sidebar still fetches that public document locally (credentials omitted, redirects refused).
- Representer contains no analytics, advertising or tracking code and does not load remote code.

### Local storage
Settings, your API keys (including optional search provider key), the summary cache (valid for 24 hours; webpages and PDFs use separate cache namespaces), chat history (including external source attributions), overview history and Skills are stored in your browser's `chrome.storage.local` on your device only. Raw PDF bytes are kept in memory only for an authorized visual session and are not written to storage. A short PDF authorization record (URL, tab, token and time — not PDF text or bytes) may be kept in `chrome.storage.session` and is cleared when the browser session ends. Use “Re-summarize” to clear a page's cache and chat, or uninstall the extension to remove all data.

### Sharing and sale
We do not sell, rent or share your data with anyone. Data is never used for advertising, creditworthiness or any purpose unrelated to the extension's single purpose.

### Children
Representer is not directed at children under 13 and does not knowingly collect their information.

### Changes and contact
Changes to this policy will be posted on this page. Questions: https://github.com/Yaphet2015/Representer/issues
