# DSH UI Style

给 **DeepSeek Harness Web** 换一套 Dracula 配色，并在输入框下方加一个**可点击的费用/余额胶囊**：显示当前模型服务商的余额或订阅额度，点开可看明细。

## 功能

### 1. Dracula 主题

- 深色用 Dracula、浅色用官方浅色变体 Alucard，通过 `theme.overrideTokens` 注册，跟随系统主题切换。
- 对话区、左右侧栏、右侧面板都读同一组主题 token，深浅色分别取 `{ light, dark }` 里的值，不写死颜色。
- 作用域是对话区（`[data-conversation-scroll]`）与输入框卡片宽度；按对话行的 `data-chat-flow-kind`（用户 / 工具调用 / 助手回复等）分别上色。
- 左侧边栏跟随对话区底色；macOS 桌面原本是半透明侧栏，这里改成同色实底。
- 右侧边栏（文件 / 浏览器 / 终端等面板）在面板内重绑 `--dsw-alias-bg-base`，与对话区同色，其他页面不受影响。
- 等宽字体经继承和 `--dsw-font-family` 下发，代码块仍使用设置里选的代码字体。
- 正文宽度跟随拖拽条：用户拖过宽度就按 `--dsh-chat-user-width` 排版，没拖时保持满宽。
- 对话区内的控件统一去圆角，这是主题风格的一部分；设置页和其他面板不受影响。

### 2. 输入框下方的费用胶囊

- 位置：`conversation.composer.dock`，与官方的 activity、usage 胶囊同一排。
- 显示当前模型服务商的摘要：
  - **DeepSeek 账号**：钱包余额。
  - **OpenCode Go 订阅**：额度已用百分比（5 小时 / 本周 / 本月三个窗口）。
- 新会话还没发过消息时，用宿主的路由默认服务商兜底，胶囊照常显示；切换模型时自动跟随。
- 点击展开明细面板：三列（周期 / 已用 / 下次重置时间）、账单链接。重置时间是本窗口下一次归零的时刻。
- 面板出现在胶囊正上方 8px，挂到 `document.body` 并用 CSS 锚点定位，不会被子滚动区裁掉；浏览器不支持锚点时改为窗口居中。
- 服务商没有读取器，或读取器依赖的服务未挂载（例如没有账号服务），胶囊不显示；读取失败只显示失败标记，不影响输入框其他条目。
- 凭据只在宿主半侧读取，密钥不下发浏览器。

## 环境要求

- 已配置模型的 DSH Web，要求 **`@deepseek-ai/dsh >= 0.2.2-rc.5`**。
- Node.js **24.9 或更新版本**。
- 浏览器支持 CSS 锚点定位（`position-anchor`）。不支持的浏览器上，面板改为窗口居中显示。

## 安装

从仓库本地安装：

```sh
git clone https://github.com/satanfire/dsh-ui-style.git
cd dsh-ui-style
dsh plugin --profile web add "$PWD"        # Web profile
dsh plugin --profile desktop add "$PWD"    # Desktop profile
```

或以依赖形式固定到某个提交：

```json
"@satanfire/dsh-ui-style": "https://codeload.github.com/satanfire/dsh-ui-style/tar.gz/<commit-sha>"
```

装完重启 `dsh web`（宿主半侧需要重启），刷新页面即可看到主题与胶囊。

## 配置

配置写在 profile 的 `cordis.patch.yml` 里，行 id 是 `dsh-ui-style`。字段全部可选：

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `usageUrl` | `https://opencode.ai/zen/go/v1/usage` | OpenCode Go 额度接口 |
| `credentialRef` | `OPENCODE_GO_API_KEY` | 凭据名；服务商配置里的 `apiKeyEnv` 优先 |
| `billingUrl` | `https://opencode.ai/console` | 面板里的账单链接 |
| `requestTimeoutMs` | `8000` | 单次额度请求超时 |
| `cacheSeconds` | `60` | 宿主持有额度结果的秒数 |
| `refreshSeconds` | `60` | 页面轮询秒数，宿主随响应下发 |

```yaml
- id: dsh-ui-style
  name: '@satanfire/dsh-ui-style'
  config:
    refreshSeconds: 120
```

新增服务商：在 `client.js` 的 `PROVIDER_COST_READERS` 增加读取函数；需要宿主代请求时在 `index.js` 的 `READERS` 增加一条，并在 `PROVIDER_REQUIREMENTS` 里写清它依赖的 Client 服务。

## 说明

- 胶囊只为“当前对话正在使用的模型”取数；没有切换模型时不会请求其他服务商。
- 额度结果在宿主缓存 `cacheSeconds` 秒，避免频繁请求。
- 主题是覆盖式样式，不修改 DSH 源码。

## 许可

[MIT](LICENSE)
