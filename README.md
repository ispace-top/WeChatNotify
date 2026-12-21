<div align="center">
  <img src="docs/banner.svg" alt="WeChatNotify — 把 NAS 通知实时推送到多通道消息平台" width="100%">

  <h1>WeChatNotify</h1>

  <p><b>把群晖 / 威联通等 NAS 的通知，实时推送到企业微信、钉钉、飞书、Telegram、Bark、PushDeer、Server酱。</b><br/>
  一条 HTTP 请求即可转发，Docker 一键部署，支持 8 个通知渠道、消息模板、失败重试与 Web 可视化配置。</p>

  <p>
    <a href="https://github.com/ispace-top/WeChatNotify/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ispace-top/WeChatNotify/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
    <a href="https://github.com/ispace-top/WeChatNotify/actions/workflows/docker-image.yml"><img src="https://img.shields.io/github/actions/workflow/status/ispace-top/WeChatNotify/docker-image.yml?style=flat-square&label=docker%20image" alt="Docker Image CI"></a>
    <a href="https://github.com/ispace-top/WeChatNotify/releases/latest"><img src="https://img.shields.io/github/v/release/ispace-top/WeChatNotify?display_name=tag&style=flat-square&label=release" alt="Latest Release"></a>
    <a href="https://hub.docker.com/r/blackheads/wechat_notify"><img src="https://img.shields.io/docker/pulls/blackheads/wechat_notify?style=flat-square" alt="Docker Pulls"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-ISC-blue?style=flat-square" alt="License: ISC"></a>
    <a href="https://github.com/ispace-top/WeChatNotify/stargazers"><img src="https://img.shields.io/github/stars/ispace-top/WeChatNotify?style=flat-square&color=e8b44c" alt="Stars"></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Node.js-24-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 24">
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5">
    <img src="https://img.shields.io/badge/Express-5-000000?style=flat-square&logo=express&logoColor=white" alt="Express 5">
    <img src="https://img.shields.io/badge/amd64%20%2B%20arm64-multi--arch-07C160?style=flat-square" alt="Multi-arch">
  </p>
</div>

---

## 💡 为什么需要它？

群晖、威联通等 NAS 自带的通知只能发邮件或短信，而邮件不即时、短信要花钱。企业微信 / 钉钉 / 飞书等应用的「自建应用」或「群机器人」恰好可以当作**免费的虚拟短信通道**：调用一个接口，消息就会以 App 通知的形式推到手机上。

本项目的定位是一个**通知协议转换器 + 多通道路由**：

```
NAS 自定义短信服务商  ──HTTP──▶  WeChatNotify  ──┬─▶ 企业微信应用 / 群机器人
（只会发 GET/POST 请求）          （Docker 里跑）   ├─▶ 钉钉 / 飞书群机器人
                                                   ├─▶ Telegram / Bark / PushDeer / Server酱
                                                   └─▶ 失败自动重试 + 去重 + 限流
```

NAS 端只需把「自定义短信服务商」的测试地址指向本项目，无需任何插件或脚本；也可以同时转发到多个平台。

## ✨ 功能特性

| 能力 | 说明 |
| :--- | :--- |
| 📨 **8 个通知渠道** | 企业微信应用 / 企业微信群机器人 / 钉钉 / 飞书 / Telegram / Bark / PushDeer / Server酱，可同时启用多个 |
| 🔗 一个 URL 搞定 | `GET/POST /notify/nas?title=...&info=...&type=...`，兼容群晖短信网关 |
| 🎯 多渠道选择 | 默认全部启用渠道；可用 `channels=wecom-webhook,bark` 只发指定渠道 |
| 📝 消息模板 | `{{title}}` `{{info}}` `{{time}}` `{{host}}` `{{type}}`，统一 NAS 告警格式 |
| 🔔 @提醒 | `at=user1,user2` / `at=all`，企业微信（应用 + 群机器人）与钉钉原生支持 |
| ⚡ access_token 缓存 | 企业微信应用 token 默认缓存 7200s、提前 5 分钟过期，并发请求合并为一次 `gettoken` |
| 🔁 失败重试队列 | 网络抖动 / 5xx / 限流等可重试错误自动进入内存队列，指数退避重试（默认 3 次） |
| 🚫 告警去重 | `DEDUPE_WINDOW_SECONDS` 内相同内容只发送一次，避免 NAS 告警风暴刷屏 |
| 🛡️ 限流与鉴权 | 可选 `AUTH_TOKEN`、按 IP 滑动窗口限流、定长比较、隐藏 `X-Powered-By`、容器非 root |
| 🖥️ **Web 控制台** | `/admin` 可视化配置渠道、发送测试消息、查看发送日志，保存后热生效（无需重启） |
| ❤️ 可观测 | `GET /health`、分级日志、Docker `HEALTHCHECK`、优雅退出 |
| 📦 部署友好 | 多阶段构建、`amd64/arm64` 多架构镜像、`docker-compose.yml`、基于 Alpine 的精简镜像 |
| ✅ 质量保障 | **117 个单元测试**（Vitest + Supertest）、TypeScript 严格模式、GitHub Actions CI |

## 🧩 工作原理

```mermaid
sequenceDiagram
    autonumber
    participant NAS as NAS（群晖短信网关）
    participant SVC as WeChatNotify
    participant CH as 各通知渠道
    participant PHONE as 手机

    NAS->>SVC: GET /notify/nas?title=磁盘告警&info=温度过高&type=text
    SVC->>SVC: 参数校验 / 鉴权 / 模板渲染 / 去重 / 限流
    par 并行发送到已启用渠道
        SVC->>CH: 企业微信应用消息
        SVC->>CH: 企业微信群机器人
        SVC->>CH: 钉钉 / 飞书 / Telegram / Bark / ...
    end
    CH-->>SVC: 每个渠道返回结果（成功 / 错误码 / 是否可重试）
    alt 全部成功
        SVC-->>NAS: HTTP 200 {"success":true,"results":[...]}
    else 存在可重试失败
        SVC->>SVC: 加入重试队列（指数退避）
        SVC-->>NAS: HTTP 202 {"success":false,"queued":true,"results":[...]}
    else 不可重试失败
        SVC-->>NAS: HTTP 502 {"success":false,"failures":[...]}
    end
    CH-->>PHONE: 手机收到通知 🔔
```

## 📦 支持的渠道

| 渠道 | `channels` 标识 | 需要配置 | 说明 |
| :--- | :--- | :--- | :--- |
| 企业微信应用消息 | `wecom-app` | `CORP_ID`、`CORP_SECRET`、`AGENT_ID` | 支持 text / textCard / markdown / html（图文），需配置企业可信 IP |
| 企业微信群机器人 | `wecom-webhook` | `WECOM_WEBHOOK_KEY` | **最简单**，5 分钟接入，不需要 corpid / secret / 可信 IP |
| 钉钉群机器人 | `dingtalk` | `DINGTALK_WEBHOOK_URL`（+`DINGTALK_SECRET`） | 支持加签安全设置、@手机号 |
| 飞书群机器人 | `feishu` | `FEISHU_WEBHOOK_URL`（+`FEISHU_SECRET`） | 支持签名校验、富文本卡片 |
| Telegram Bot | `telegram` | `TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID` | 需要能访问 Telegram API |
| Bark（iOS） | `bark` | `BARK_KEY` | 通过 Bark App 推送到 iPhone |
| PushDeer | `pushdeer` | `PUSHDEER_KEY` | 自建或官方服务 |
| Server酱 | `serverchan` | `SERVERCHAN_KEY` | 通过 Server 酱服务号推送 |

> 只填了哪些渠道的凭证就自动启用哪些渠道；也可以用 `CHANNELS=wecom-app,bark` 显式指定。

## 🚀 快速开始

### 方式一：企业微信群机器人（推荐，5 分钟接入）

1. 在企业微信群里打开「群机器人」→ 添加机器人 → 复制 Webhook 地址中的 `key`；
2. 启动容器：

```bash
docker run -d \
  --name wechat-notify \
  --restart unless-stopped \
  -p 2180:80 \
  -v wechat-notify-data:/data \
  -e WECOM_WEBHOOK_KEY="你的群机器人key" \
  -e TZ=Asia/Shanghai \
  blackheads/wechat_notify:latest
```

3. 发一条测试消息：

```bash
curl "http://NAS_IP:2180/notify/nas?title=NAS测试&info=Hello&type=text"
```

### 方式二：企业微信应用消息（可发私信 / 支持图文）

1. 打开 [企业微信官网](https://work.weixin.qq.com/) 注册企业（个人也可以注册，无需认证）；
2. 管理后台 → **我的企业 → 企业信息**，复制 **企业 ID**（`CORP_ID`）；
3. 管理后台 → **应用管理 → 自建 → 创建应用**，记录 **AgentId**（`AGENT_ID`）和 **Secret**（`CORP_SECRET`）；
4. 应用详情 → **企业可信IP**，添加 NAS 所在网络的**公网出口 IP**（未配置会报 `60020`）；
5. **通讯录 → 成员详情 → 账号** 即成员的 `UserID`，可填入 `TO_USER`（默认 `@all`）；
6. 启动容器：

```bash
docker run -d \
  --name wechat-notify \
  --restart unless-stopped \
  -p 2180:80 \
  -v wechat-notify-data:/data \
  -e CORP_ID="你的企业ID" \
  -e CORP_SECRET="应用Secret" \
  -e AGENT_ID="应用AgentId" \
  -e TO_USER="@all" \
  -e TZ=Asia/Shanghai \
  blackheads/wechat_notify:latest
```

### 方式三：Web 控制台可视化配置（多通道）

```bash
docker run -d \
  --name wechat-notify \
  --restart unless-stopped \
  -p 2180:80 \
  -v wechat-notify-data:/data \
  -e ADMIN_PASSWORD="设置一个强密码" \
  -e TZ=Asia/Shanghai \
  blackheads/wechat_notify:latest
```

然后访问 `http://NAS_IP:2180/admin`，用 `admin` / 你设置的密码登录（用户名可用 `ADMIN_USERNAME` 修改），勾选渠道、填写参数、保存即可生效。

### 方式四：docker compose

```bash
cp .env.example .env   # 至少填写一个渠道，或设置 ADMIN_PASSWORD 后去 /admin 配置
docker compose up -d
```

启动后访问 `http://NAS_IP:2180/health`，返回 `{"status":"ok",...}` 即部署成功。

## 🖥️ Web 控制台

设置 `ADMIN_PASSWORD` 后即可使用可视化控制台（HTTP Basic Auth 登录）：

![Web 控制台](docs/admin.png)

- ✅ 勾选启用渠道、填写参数、保存后**立即生效**并写入配置文件（默认 `/data/config.json`，请挂载卷持久化）
- ✅ 一键发送测试消息，直接看到每个渠道的成功/失败原因
- ✅ 查看最近发送日志（标题、状态、各渠道结果），排查“NAS 说成功了但手机没收到”
- ⚠️ 控制台会显示渠道密钥，请只在内网 / VPN 中使用，并设置强密码；配置文件权限为 `0600`

## ⚙️ 环境变量

### 通知渠道

| 渠道 | 变量 | 必填 | 默认值 | 说明 |
| :--- | :--- | :---: | :--- | :--- |
| 通用 | `CHANNELS` | ❌ | 自动探测 | 逗号分隔的渠道列表，显式指定启用哪些渠道 |
| 企业微信应用 | `CORP_ID` | ✅ | - | 企业 ID |
| 企业微信应用 | `CORP_SECRET` | ✅ | - | 应用 Secret |
| 企业微信应用 | `AGENT_ID` | ✅ | - | 应用 AgentId |
| 企业微信应用 | `TO_USER` | ❌ | `@all` | 默认接收人，多个用 `\|` 分隔 |
| 企业微信应用 | `AUTHOR` | ❌ | `NAS 通知` | 图文消息作者 |
| 企业微信应用 | `URL` | ❌ | `https://work.weixin.qq.com/` | 消息点击跳转链接 |
| 企业微信应用 | `THUMB_ID` | ❌ | - | 图文消息缩略图 `media_id`（`type=html` 必填） |
| 企业微信群机器人 | `WECOM_WEBHOOK_KEY` | ✅ | - | 群机器人 webhook 的 key（也接受 `WECOM_WEBHOOK_URL`） |
| 钉钉 | `DINGTALK_WEBHOOK_URL` | ✅ | - | 群机器人 Webhook 地址 |
| 钉钉 | `DINGTALK_SECRET` | ❌ | - | 加签 Secret（安全设置选「加签」时填写） |
| 飞书 | `FEISHU_WEBHOOK_URL` | ✅ | - | 群机器人 Webhook 地址 |
| 飞书 | `FEISHU_SECRET` | ❌ | - | 签名校验 Secret |
| Telegram | `TELEGRAM_BOT_TOKEN` | ✅ | - | Bot Token |
| Telegram | `TELEGRAM_CHAT_ID` | ✅ | - | 用户 ID 或群 ID（`-100...`） |
| Bark | `BARK_KEY` | ✅ | - | Bark Key |
| Bark | `BARK_URL` | ❌ | `https://api.day.app` | 自建 Bark 服务地址 |
| Bark | `BARK_GROUP` | ❌ | - | Bark 分组 |
| PushDeer | `PUSHDEER_KEY` | ✅ | - | PushKey |
| PushDeer | `PUSHDEER_URL` | ❌ | `https://api2.pushdeer.com` | 自建服务地址 |
| Server酱 | `SERVERCHAN_KEY` | ✅ | - | SendKey |
| Server酱 | `SERVERCHAN_URL` | ❌ | `https://sctapi.ftqq.com` | 服务地址 |

### 服务与安全

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `AUTH_TOKEN` | - | 通知接口访问令牌：配置后必须携带 `?token=xxx`（也支持 `X-Auth-Token` / `Authorization: Bearer`） |
| `PORT` | `80` | 容器内监听端口 |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` |
| `HOST_LABEL` | 容器 hostname | 模板变量 `{{host}}` 的取值，建议设置为 NAS 名称 |
| `TEMPLATE` | 空 | 消息模板，支持 `{{title}}` `{{info}}` `{{time}}` `{{host}}` `{{type}}`，可用字面量 `\n` 表示换行 |
| `RETRY_MAX_ATTEMPTS` | `3` | 最大尝试次数（含首次），`1` 表示关闭重试 |
| `RETRY_BASE_DELAY_MS` | `1000` | 首次重试等待毫秒数，之后按 2 倍指数退避 |
| `DEDUPE_WINDOW_SECONDS` | `0` | 去重窗口（秒），`0` 表示关闭 |
| `RATE_LIMIT_MAX` | `60` | 每个 IP 在窗口内最大请求数，`0` 表示关闭 |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | 限流窗口（秒） |
| `ADMIN_USERNAME` | `admin` | Web 控制台用户名 |
| `ADMIN_PASSWORD` | - | 设置后启用 `/admin` Web 控制台 |
| `CONFIG_FILE` | `data/config.json` | 配置文件路径（Docker 镜像内为 `/data/config.json`） |

> 完整示例见 [.env.example](.env.example)。

## 📡 API 文档

### `GET | POST /notify/nas`（简写 `/notify` 同样可用）

发送一条通知。参数可以放在 query string，也可以放在 `application/x-www-form-urlencoded` 或 JSON body 中。

| 参数 | 必填 | 说明 |
| :--- | :---: | :--- |
| `title` | ⚠️ | 通知标题；`title` 与 `info` 至少传一个 |
| `info` | ⚠️ | 通知正文；也可用 `content` 作为别名 |
| `type` | ❌ | `text` / `markdown` / `textCard` / `html`（大小写不敏感）。未指定时：配置了企业微信 `THUMB_ID` 用 `html`，否则用 `text` |
| `channels` | ❌ | 指定渠道，如 `wecom-webhook,bark`；也支持别名（`wecom` / `dingding` / `lark` / `tg` / `sc`） |
| `at` | ❌ | @提醒目标（成员 UserID / 手机号），`all` 表示所有人；也可用 `mentioned` |
| `toUser` | ❌ | 企业微信应用消息接收人，覆盖 `TO_USER`（也支持 `to_user` / `touser`） |
| `token` | ❌ | 配置 `AUTH_TOKEN` 后必填；也可用请求头 `X-Auth-Token` 或 `Authorization: Bearer <token>` |

**示例**

```bash
# 纯文本，发送到所有已启用渠道
curl "http://NAS_IP:2180/notify/nas?title=NAS告警&info=磁盘温度过高&type=text"

# markdown + @提醒，只发企业微信应用
curl "http://NAS_IP:2180/notify/nas?title=NAS告警&info=磁盘温度过高&type=markdown&channels=wecom-app&at=user1,user2"

# POST 表单
curl -X POST "http://NAS_IP:2180/notify/nas" \
  -d "title=NAS告警" -d "info=磁盘温度过高" -d "type=text"
```

**响应**

| HTTP | 含义 | 响应示例 |
| :--- | :--- | :--- |
| `200` | 全部渠道发送成功 / 命中去重 | `{"code":200,"data":{"success":true,"msg":"Msg send!","results":[...]}}` |
| `202` | 存在可重试失败，已加入重试队列 | `{"code":202,"data":{"success":false,"queued":true,"msg":"部分渠道发送失败，已加入重试队列","results":[...]}}` |
| `400` | 参数错误 | `{"code":400,"data":{"success":false,"msg":"缺少必需参数：title 或 info"}}` |
| `401` | 未授权 | `{"code":401,"data":{"success":false,"msg":"未授权：token 缺失或不正确"}}` |
| `429` | 触发限流（带 `Retry-After`） | `{"code":429,"data":{"success":false,"msg":"请求过于频繁，请 60 秒后重试"}}` |
| `502` | 全部渠道失败或存在不可重试失败 | `{"code":502,"data":{"success":false,"failures":[{"channel":"bark","error":"..."}]}}` |

### `GET /health`

健康检查（供 Docker `HEALTHCHECK` / 负载均衡探活），无需鉴权：

```json
{ "status": "ok", "name": "wechat-notify", "version": "1.2.0", "channels": ["wecom-app", "bark"], "uptimeSeconds": 42 }
```

### 管理接口（需 Basic Auth）

| 路径 | 说明 |
| :--- | :--- |
| `GET /admin/api/config` | 读取当前渠道配置与表单 schema |
| `POST /admin/api/config` | 保存渠道配置（写入配置文件并热更新） |
| `POST /admin/api/test` | 发送测试消息 |
| `GET /admin/api/logs?limit=50` | 最近发送日志 |
| `GET /admin/api/status` | 渠道、队列、运行时长状态 |

## 📲 群晖 NAS 配置教程

1. **拉取镜像**：在群晖 Docker 套件中注册表中搜索 `wechat_notify`，或使用 `docker pull blackheads/wechat_notify:latest`；建议固定版本号（如 `1.2.0`）。
2. **配置短信服务商**：控制面板 → 通知设置 → 短信 → 新增短信服务商。

   <img src="pic/step-1.png" width="640px" alt="群晖通知设置">

3. **填写测试地址**：名称随意，测试网址填入 `http://NAS_IP:2180/notify/nas?title=title&info=hello world&type=text`。

   <img src="pic/step-2.png" width="640px" alt="群晖短信服务商配置">

> 若启用了 `AUTH_TOKEN`，地址末尾追加 `&token=你的令牌` 即可。
> 历史版本中的 `type='text'`（带引号）写法仍然兼容，会自动去除引号。

## 📨 消息类型与渠道映射

`type` 会按渠道能力自动适配（不支持的会降级为文本 / markdown）：

| `type` | 企业微信应用 | 企业微信群机器人 | 钉钉 | 飞书 | Telegram / Bark / PushDeer / Server酱 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `text` | text | text | text | text | 文本 |
| `markdown` | markdown | markdown | markdown | post 富文本 | 文本 / markdown |
| `textCard` | textcard 卡片 | markdown | markdown | post 富文本 | 文本 |
| `html` | mpnews 图文（需 `THUMB_ID`） | markdown | markdown | post 富文本 | 文本 |

## 🧰 常见渠道配置提示

<details>
<summary><b>企业微信群机器人</b></summary>

群设置 → 群机器人 → 添加 → 复制 Webhook 地址，取 `key=` 后面的部分填入 `WECOM_WEBHOOK_KEY`。群机器人无需可信 IP，最适合个人使用。
</details>

<details>
<summary><b>钉钉群机器人</b></summary>

群设置 → 智能群助手 → 添加机器人 → 自定义 → 安全设置建议选择「加签」，把 Webhook 地址与加签 Secret 填入 `DINGTALK_WEBHOOK_URL` / `DINGTALK_SECRET`。若选择「自定义关键词」，请确保消息中包含关键词。
</details>

<details>
<summary><b>飞书群机器人</b></summary>

群设置 → 群机器人 → 添加机器人 → 自定义机器人，复制 Webhook 地址；如开启「签名校验」，把 Secret 填入 `FEISHU_SECRET`。
</details>

<details>
<summary><b>Telegram Bot</b></summary>

找 [@BotFather](https://t.me/BotFather) 创建 Bot 获取 Token；给 Bot 发一条消息后访问 `https://api.telegram.org/bot<TOKEN>/getUpdates` 获取 `chat_id`（群 ID 通常以 `-100` 开头）。
</details>

<details>
<summary><b>Bark / PushDeer / Server酱</b></summary>

分别填写 `BARK_KEY`、`PUSHDEER_KEY`、`SERVERCHAN_KEY` 即可；自建服务可通过 `BARK_URL` / `PUSHDEER_URL` / `SERVERCHAN_URL` 指向自己的地址。
</details>

## 🖥️ 本地开发

环境要求：**Node.js ≥ 20**（推荐 22/24）。

```bash
git clone https://github.com/ispace-top/WeChatNotify.git
cd WeChatNotify
npm ci

cp .env.example .env   # 填写至少一个渠道
npm run dev            # 开发模式（自动读取 .env、修改后自动重启）

npm run typecheck      # TypeScript 类型检查
npm test               # 运行单元测试（117 个）
npm run build && npm start   # 编译并启动生产版本
```

项目结构：

```
WeChatNotify/
├── src/
│   ├── main.ts            # 启动入口：加载配置、监听端口、优雅退出
│   ├── app.ts             # Express 路由（通知接口 / 健康检查 / 鉴权）
│   ├── admin.ts           # Web 控制台（Basic Auth + JSON API）
│   ├── admin_page.ts      # 单文件管理页面
│   ├── config.ts          # 环境变量解析与校验
│   ├── config_store.ts    # 配置文件读写与合并
│   ├── channels.ts        # 渠道元数据 / 默认值 / 校验
│   ├── messages.ts        # 参数解析 / 模板渲染 / 消息转换
│   ├── service.ts         # 模板应用
│   ├── queue.ts           # 失败重试队列（指数退避）
│   ├── guards.ts          # 去重 / 限流
│   ├── logs.ts            # 发送日志环形缓冲
│   ├── runtime.ts         # 运行时状态与渠道热更新
│   ├── providers/         # 8 个渠道实现 + 注册表
│   └── ...
├── test/                  # Vitest 单元测试
├── docs/                  # README 头图与截图
├── Dockerfile             # 多阶段构建（非 root 运行）
└── docker-compose.yml     # NAS Compose 部署示例
```

## 🔧 CI/CD 与镜像发布

| 工作流 | 触发 | 内容 |
| :--- | :--- | :--- |
| [`ci.yml`](.github/workflows/ci.yml) | push `main` / PR | 类型检查 + 117 个单元测试 + 编译 |
| [`docker-image.yml`](.github/workflows/docker-image.yml) | 推送 `v*` tag / 手动触发 | 构建并推送 `amd64` + `arm64` 多架构镜像到 Docker Hub |

发布新版本：

```bash
# 1. 修改 package.json / CHANGELOG.md 中的版本号
# 2. 打 tag 并推送，工作流会自动构建多架构镜像
git tag v1.3.0
git push origin v1.3.0
# 3. 创建 GitHub Release 记录更新说明
gh release create v1.3.0 --generate-notes
```

## ❓ 常见问题

<details>
<summary><b>收不到消息？</b></summary>

1. 先访问 `http://NAS_IP:2180/health` 确认服务存活，并查看返回的 `channels` 是否包含你配置的渠道；
2. 用 `curl` 直接请求一次，根据响应里的 `results` / `failures` 判断是哪个渠道失败、错误码是什么；
3. 访问 `/admin`（需密码）查看最近发送日志；或 `docker logs -f wechat-notify`；
4. 确认接收人 / 群机器人 key 是否正确、成员是否在应用可见范围内。
</details>

<details>
<summary><b>响应 202 是什么意思？</b></summary>

说明部分渠道发送失败，但错误属于可重试类型（网络超时、5xx、限流等），服务已把消息放入重试队列，会在后台按 1s、2s、4s… 指数退避自动重试。可在 `/admin` 的 `status` 接口查看队列状态，或看日志中的「重试发送成功 / 失败」记录。
</details>

<details>
<summary><b>如何避免 NAS 告警刷屏？</b></summary>

设置 `DEDUPE_WINDOW_SECONDS=60`，相同渠道 + 相同内容的告警在 60 秒内只会发送一次；返回体中会带 `deduped: true`。
</details>

<details>
<summary><b>常见企业微信错误码</b></summary>

| errcode | 含义 | 处理方式 |
| :--- | :--- | :--- |
| `40001` | 不合法的 Secret / 凭据 | 检查 `CORP_SECRET` |
| `40013` | 不合法的企业 ID | 检查 `CORP_ID` |
| `40014` / `42001` | access_token 不合法 / 已过期 | 企业微信应用渠道会自动刷新重试 |
| `40056` | 不合法的 AgentId | 检查 `AGENT_ID` |
| `45009` | 接口调用超过频率限制 | 降低发送频率；可重试 |
| `60020` | 请求 IP 不在企业可信 IP 中 | 应用详情 → 企业可信IP，加入 NAS 公网出口 IP |
| `81013` | 接收人无效 / 不在应用可见范围 | 检查 `TO_USER` 与可见范围 |
| `93000` | 群机器人 Webhook 无效 | 检查 `WECOM_WEBHOOK_KEY` |

> 错误码以[企业微信官方文档](https://developer.work.weixin.qq.com/document/path/90313)为准，可用[官方排查工具](https://open.work.weixin.qq.com/devtool/query)查询。
</details>

<details>
<summary><b>钉钉 / 飞书 / Telegram 常见错误</b></summary>

- 钉钉 `310000`：消息中缺少「自定义关键词」或签名不正确 → 检查 `DINGTALK_SECRET`；
- 飞书 `19021`：签名校验失败 → 检查 `FEISHU_SECRET`；`19024`：关键词不匹配；
- Telegram `401`：Bot Token 错误；`429`：触发限流（会自动重试）。
</details>

<details>
<summary><b>能在公网直接暴露吗？</b></summary>

不建议。默认无鉴权。若必须暴露，请务必配置 `AUTH_TOKEN` 与 `ADMIN_PASSWORD`，并放在反向代理 / VPN 之后，同时限制来源 IP。
</details>

<details>
<summary><b>忘记 Web 控制台密码 / 想重置配置？</b></summary>

修改容器环境变量 `ADMIN_PASSWORD` 后重启即可（旧密码失效）；配置保存在挂载卷的 `data/config.json`，删除该文件会回退到环境变量配置。
</details>

<details>
<summary><b>用 bind mount 挂载 data 目录后保存配置失败？</b></summary>

容器内以非 root 用户（uid 1000）运行。如果使用 `-v ./data:/data` 这类 bind mount，需要确保宿主机目录对 uid 1000 可写，例如在 NAS 上执行 `sudo chown -R 1000:1000 ./data`。更省事的方式是使用命名卷：`-v wechat-notify-data:/data`（compose 示例默认就是命名卷）。
</details>

<details>
<summary><b>如何升级镜像？</b></summary>

```bash
docker compose pull && docker compose up -d
# 或
docker pull blackheads/wechat_notify:latest
```
</details>

## 🤝 参与贡献

欢迎提 [Issue](https://github.com/ispace-top/WeChatNotify/issues) 或 PR：

- 修复 bug / 新增功能时请补上对应单元测试；
- 提交前请确保 `npm run typecheck && npm test && npm run build` 全部通过；
- 新增通知渠道请实现 `src/providers/types.ts` 中的 `NotificationProvider` 接口，并在 `registry.ts` 注册；
- 如果这个项目帮你省下了短信费，欢迎点个 **⭐ Star** 支持一下！

## 📄 License

基于 [ISC License](LICENSE) 开源。

---

<div align="center">
  <sub>Made with 💚 by <a href="https://github.com/ispace-top">ispace-top</a> · 把每一台旧设备都用起来</sub>
</div>
