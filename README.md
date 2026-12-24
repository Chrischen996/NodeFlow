# NodeFlow

NodeFlow 是一个用于集中查看多台 Pi Node 电脑运行情况的工作台原型。界面把 Pi Node、Docker、OpenConnect、主机资源和网络质量串成一条可读的运行链路，方便快速定位异常位置。

> 默认模式为**前端演示原型**，使用模拟节点数据；设置 `VITE_NODEFLOW_API` 后，工作台会改为每 5 秒读取真实云端快照。重启操作仍为本地模拟，不会控制真实设备。

## 本地运行

需要 Node.js 20 或更高版本，并安装 npm。

```bash
npm install
npm run dev
```

运行类型检查和生产构建：

```bash
npm run typecheck
npm run build
npm run preview
```

## 自动化测试

端到端测试使用 Playwright 驱动本机已安装的 Google Chrome，默认覆盖桌面布局，不下载额外的浏览器内核。

```bash
# 无头模式
npm run test:e2e

# AI 代理协议、思考参数与安全校验单测
npm run test:server

# 打开 Chrome 观察交互
npm run test:e2e:headed

# 只运行一个测试文件
npx playwright test tests/workbench.spec.ts
```

Playwright 共 38 个用例，会检查控制台错误、页面异常、树形布局与节点边界、`1280×720` 桌面适配、连线状态筛选与动画、悬停和选中反馈、第三台电脑的详情弹窗与焦点恢复、重启确认流程、AI 运维助手的异常洞察与处理建议、可拖动 AI Agent 宠物的移动/持久化/隐藏/聊天互动/形象切换与自由溜达，以及 Excalidraw 风格思维白板的分支组织、动态连线、独立折叠、工具轨迹和窄面板适配；真实 AI 设置部分覆盖本地保存、代理请求、动作白名单、请求竞态、失败回退、多步读写工具循环、状态回读、处理建议确认、思考降级和步数上限。服务端另有 17 组 `node:test` 用例覆盖 Responses、Chat Completions、OpenRouter、Agent 工具协议、trace 清洗、思考等级、错误脱敏、413 与 CORS/SSRF 校验。所有自动化模型请求均使用模拟响应，不会调用真实服务商或产生费用。失败时会在 `test-results/` 中保存截图和 Playwright trace，并生成 `playwright-report/` 报告。

本机 Chrome 并发较高时，Playwright trace 写入可能超时；如需稳定复验，可运行 `npx playwright test --workers=1 --trace=off`。

## 原型中已有的界面

- 工作台总览：集群概况、工作流链路、主机资源、服务检查和最近异常。
- 节点管理：查看六台示例设备并按名称、编号或位置搜索。
- 告警记录：查看模拟的服务异常、网络问题和离线事件。
- AI 运维助手：基于 `src/aiOps.ts` 的确定性规则推理，监听主机心跳离线、Docker Engine、Pi Node、OpenConnect VPN、网络卡顿与 CPU/内存/磁盘资源阈值；输出带证据、严重度和置信度的异常洞察，以及带优先级、原因和人工确认标记的处理建议队列。重启类建议必须走现有确认弹窗，不会自动改动真实设备。后续接入采集器后，分析结果将由云端实时快照驱动。
- AI Agent 电子宠物：默认采用 ChatGPT / Codex 桌宠风格的蓝色小机器人，也支持切换 Nova 蓝白猫耳、Dewey 像素小鸭和 Fireball 小火苗。宠物不固定在页面或底部 Dock，可拖到屏幕任意位置并默认在附近自由溜达（方向键也可微调），点击展开白板面板。它不只是文字聊天：配置真实模型后，会先调用工作台工具有界地多步观察，再根据最新状态回答或执行白名单动作；对话以 Excalidraw 风格思维导图呈现，根节点持续固定可见，每个问题展开为独立主题分支，Agent 工具步骤和回答分别成为胶带卡片节点，并由随滚动与尺寸变化重绘的手绘曲线连接。每个分支都可单独折叠，在 `340×440` 窄面板内保持纵向滚动且不横向溢出。喂食、陪玩、摸摸头、安抚、切换形象、查询或定位节点、确认/处理异常以及打开 AI 运维和工作台都可通过自然语言完成，对话也会同步更新宠物状态、心情、气泡和成长等级。明确单步指令由本地确定性逻辑直接执行；未配置 Key 时仍可本地巡检和执行“先看看深圳再定位它”这类有限复合指令；模型请求失败时会保留本地回复并明确提示。
- 选择侧边栏节点，可切换链路、服务和主机指标；页面明确标记演示模式。

## 接入真实 AI 模型

可以在聊天框右上角的 **AI** 按钮里填写 `API URL`、`API Key`、模型、接口协议和思考等级；也可以复制 `.env.example` 为 `.env`，用服务端配置统一提供给所有访问者：

```bash
cp .env.example .env
# 编辑 .env 后重启 npm run dev
```

| 环境变量 | 说明 | 默认值 |
| --- | --- | --- |
| `AI_API_URL` | OpenAI 兼容服务的基础地址，也可填写完整的 `/responses` 或 `/chat/completions` 地址 | `https://api.openai.com/v1` |
| `AI_API_KEY` | 服务端保存的模型密钥；也兼容 `OPENAI_API_KEY` | 空 |
| `AI_MODEL` | 模型名称 | `gpt-5-mini` |
| `AI_PROTOCOL` | `auto`、`responses` 或 `chat`；`auto` 对 OpenAI 使用 Responses，其他兼容服务默认 Chat Completions | `auto` |
| `AI_REASONING_EFFORT` | `off`、`low`、`medium` 或 `high` | `medium` |
| `AI_TIMEOUT_MS` | 单次模型请求超时毫秒数，范围 1 秒到 5 分钟 | `60000` |
| `AI_ALLOWED_ORIGINS` | 允许访问 AI 代理的额外 Origin，用英文逗号分隔 | 空 |
| `AI_ALLOW_PRIVATE_NETWORK` | 设为 `1` 时允许本机/内网或 HTTP 模型地址，供 Ollama 等本地服务使用 | `0` |

- **协议与思考等级**：Responses 与 OpenRouter 使用 `reasoning` 参数，其他 Chat Completions 兼容端点使用 `reasoning_effort`；`off` 不发送思考参数。如果上游明确表示不支持该参数，服务端会自动关闭思考参数重试一次，并在结果中提示。界面只展示最终回复，不展示模型内部思考内容。
- **密钥保存**：浏览器里填写的 Key 只存在当前标签页的 `sessionStorage`，不会写入 `localStorage`、配置接口响应或错误文案；URL、模型、协议和思考等级保存在 `localStorage`。服务端 `.env` 中的 Key 不会下发到浏览器；浏览器留空时会使用服务端 Key。
- **Agent 循环与执行边界**：每一轮由前端把消息、最新工作台上下文和已有 `trace` 发给 `/api/ai/chat`；服务端只让模型返回一个 `tool_call` 或 `final`，由前端执行工具并把结果写回 `trace` 后再进入下一轮。最多执行 3 次工具调用、4 轮模型请求，整个任务 90 秒超时。只读工具覆盖集群汇总、节点列表/详情、异常列表和宠物状态；写工具仅限宠物动作、宠物偏好、页面导航、异常确认/处理和调起处理建议。工具参数、ID 与最终 `effects` 都会二次校验，模型不能执行 shell 或真实设备命令；重启等操作仍进入原有确认弹窗。兼容旧 `{ reply, effect }` 响应，畸形 JSON 不会触发动作。模型不支持当前思考等级时，首轮自动关闭参数重试，后续轮沿用 `off`。
- **本地模型**：连接 `http://127.0.0.1` 或内网地址时设置 `AI_ALLOW_PRIVATE_NETWORK=1`，并建议只在本机或受信网络使用。公网地址默认必须使用 HTTPS，且会拦截本机、私网、元数据地址和 URL 中的凭据/密钥参数。
- **公开部署**：`/api/ai/*` 没有内置账号鉴权；若使用服务端 Key 并开放公网访问，请在反向代理层增加登录校验与限流，并通过 `AI_ALLOWED_ORIGINS` 限定来源。当前未做 DNS 解析后的 IP 复核，公网部署还应配合出口网络策略。

当前仓库没有附带真实服务商密钥，因此自动化验证覆盖的是代理协议、请求参数、模拟响应和错误路径；填入你自己的 URL、Key 与模型后即可从页面直接验证真实服务连通性。

## 本机打通采集器与云端 API

云服务与采集器均为 Node.js 24 零依赖模块，适合部署在小型 Linux 云服务器（如灵梦云美国服务器）。

1. 在 `server/nodes.json` 配置设备与令牌，或通过 `NODEFLOW_TOKENS` 传入 JSON，例如 `{"NF-YY-01":"替换成随机长令牌"}`。
2. 启动云端：`PORT=8787 NODEFLOW_TOKENS='{"NF-YY-01":"token-1"}' node server/index.mjs`。
3. 启动前端开发服务：`VITE_NODEFLOW_API=http://127.0.0.1:8787 npm run dev` 开启实时模式；不设置该变量时保留演示数据。也可由云端通过 `WEB_SERVER_URL=http://127.0.0.1:5173` 代理前端开发页面，或在生产部署时先 `npm run build`，让云端自动托管 `dist/` 静态页面。
4. 在每台电脑运行采集器：

```bash
NODE_ID=NF-YY-01 NODE_NAME='岳阳 · 节点 01' LOCATION=岳阳 \
DEVICE_TOKEN='token-1' CLOUD_URL='https://你的域名/api/ingest' \
node agent/index.mjs
```

Windows Docker Desktop 使用 `DOCKER_HOST=npipe:////./pipe/docker_engine`，macOS 默认读取 `~/.docker/run/docker.sock`，Linux 默认读取 `/var/run/docker.sock`。云端超过 15 秒无心跳会标记离线，数据保存在 `server/data/nodes.json`，每台节点最多保留 200 条历史。

## 建议的下一步架构

面向约六台电脑，先保持组件简单：

1. **每台电脑运行一个轻量采集器**：按明确的指标白名单读取主机 CPU、内存、磁盘和网络状态，并检查 Pi Node、Docker、OpenConnect 的运行状态。卡顿判断先由延迟、抖动、丢包和主机负载等指标组合得出。
2. **采集器主动连接云端**：通过带设备身份令牌的加密出站连接上报心跳和指标，避免云端直接访问家庭网络，也不要求向工作台上传本地账号文件或密钥。
3. **云端 API 保存节点快照和有限历史**：提供节点注册、鉴权、状态上报和查询接口；六台设备可先用一个 API 服务和轻量数据库，并按需设置历史数据保留时间。
4. **工作台改为读取真实 API**：用最新快照显示链路状态，用历史指标解释卡顿，并由云端规则生成可追踪的告警；AI 运维助手复用同一份快照数据在云端或前端做可解释分析。

目前仓库已包含第 1–4 步的本地最小闭环：只读采集器、设备令牌鉴权、云端快照与前端实时展示。远程重启命令通道、正式 HTTPS 域名和岳阳/长沙设备安装仍待部署。
