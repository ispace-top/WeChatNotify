<div align="center">
  <img src="docs/banner.svg" alt="WeChatNotify — 把 NAS 通知实时推送到企业微信" width="100%">

  <h1>WeChatNotify</h1>

  <p><b>把群晖 / 威联通等 NAS 的通知，实时推送到企业微信（微信）。</b><br/>
  一条 HTTP 请求即可转发，Docker 一键部署，支持 text / textCard / html 三种消息类型。</p>

  <p>
    <a href="https://github.com/ispace-top/WeChatNotify/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ispace-top/WeChatNotify/ci.yml?branch=main&style=flat-square&label=CI" alt="CI"></a>
    <a href="https://github.com/ispace-top/WeChatNotify/actions/workflows/docker-image.yml"><img src="https://img.shields.io/github/actions/workflow/status/ispace-top/WeChatNotify/docker-image.yml?style=flat-square&label=docker%20image" alt="Docker Image CI"></a>
    <a href="https://github.com/ispace-top/WeChatNotify/releases/latest"><img src="https://img.shields.io/github/v/release/ispace-top/WeChatNotify?display_name=tag&style=flat-square&label=release" alt="Latest Release"></a>
    <a href="https://hub.docker.com/r/blackheads/wechat_notify"><img src="https://img.shields.io/docker/pulls/blackheads/wechat_notify?style=flat-square" alt="Docker Pulls"></a>
    <a href="https://hub.docker.com/r/blackheads/wechat_notify"><img src="https://img.shields.io/docker/image-size/blackheads/wechat_notify/latest?style=flat-square" alt="Image Size"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-ISC-blue?style=flat-square" alt="License: ISC"></a>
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

群晖、威联通等 NAS 自带的通知只能发邮件或短信，而邮件不即时、短信要花钱。企业微信的「自建应用」恰好可以当作**免费的虚拟短信通道**：只要调用一个接口，消息就会以微信通知的形式推到手机上。

本项目的定位就是一个**协议转换器**：

```
NAS 自定义短信服务商  ──HTTP──▶  WeChatNotify  ──企业微信 API──▶  企业微信 / 微信
（只会发 GET/POST 请求）          （本项目，Docker 里跑）           （手机上收通知）
```

NAS 端只需把「自定义短信服务商」的测试地址指向本项目，无需任何插件或脚本。

## ✨ 功能特性

| 能力 | 说明 |
| :--- | :--- |
| 📨 标准企业微信应用消息 | `text` 纯文本 / `textCard` 文本卡片 / `html` 图文消息（mpnews） |
| 🔗 一个 URL 搞定 | `GET/POST /notify/nas?title=...&info=...&type=...`，兼容群晖短信网关 |
| ⚡ access_token 缓存 | 默认缓存 7200s、提前 5 分钟过期，并发请求合并为一次 `gettoken`，避免触发接口频率限制 |
| 🔁 失败自动重试 | token 失效（40001 / 40014 / 42001）时自动刷新并重试一次 |
| 🛡️ 安全加固 | 可选 `AUTH_TOKEN`、定长比较防时序攻击、隐藏 `X-Powered-By`、容器内非 root 运行 |
| ❤️ 可观测 | `GET /health` 健康检查、分级日志、Docker `HEALTHCHECK`、优雅退出 |
| 📦 部署友好 | 多阶段构建、`amd64/arm64` 多架构镜像、`docker-compose.yml`、基于 Alpine 的精简镜像 |
| ✅ 质量保障 | 48 个单元测试（Vitest + Supertest）、TypeScript 严格模式、GitHub Actions CI |

## 🧩 工作原理

```mermaid
sequenceDiagram
    autonumber
    participant NAS as NAS（群晖短信网关）
    participant SVC as WeChatNotify
    participant WX as 企业微信 API
    participant PHONE as 手机（企业微信 / 微信）

    NAS->>SVC: GET /notify/nas?title=磁盘告警&info=温度过高&type=text
    SVC->>SVC: 校验参数 / 鉴权 / 选择消息类型
    alt access_token 已缓存
        SVC->>SVC: 直接使用缓存 token
    else 缓存失效
        SVC->>WX: GET /cgi-bin/gettoken?corpid&corpsecret
        WX-->>SVC: access_token（缓存 7200s）
    end
    SVC->>WX: POST /cgi-bin/message/send?access_token=...
    WX-->>SVC: { "errcode": 0, "errmsg": "ok" }
    SVC-->>NAS: HTTP 200 {"code":200,"data":{"success":true,"msg":"Msg send!"}}
    WX-->>PHONE: 微信收到应用消息通知 🔔
```

## 🚀 快速开始

### 1️⃣ 准备企业微信应用（一次性，约 5 分钟）

1. 打开 [企业微信官网](https://work.weixin.qq.com/) 注册企业（个人也可以注册，无需认证）；
2. 管理后台 → **我的企业 → 企业信息**，复制 **企业 ID**（对应 `CORP_ID`）；
3. 管理后台 → **应用管理 → 自建 → 创建应用**，填写名称/头像后创建；
4. 进入应用详情，记录 **AgentId**（`AGENT_ID`）和 **Secret**（`CORP_SECRET`）；
5. 同一页面的 **企业可信IP** 中，添加 NAS 所在网络的**公网出口 IP**（发消息接口要求，未配置会报 `60020`；若页面要求先配置可信域名或接收消息服务器 URL，按提示填写即可）；
6. **通讯录 → 成员详情 → 账号** 即成员的 `UserID`，可填入 `TO_USER`（默认 `@all` 发给全部可见成员）；
7. 手机上安装「企业微信」并加入该企业，确保成员在应用的**可见范围**内。

### 2️⃣ 启动服务

**方式一：docker run**

```bash
docker run -d \
  --name wechat-notify \
  --restart unless-stopped \
  -p 2180:80 \
  -e CORP_ID="你的企业ID" \
  -e CORP_SECRET="应用Secret" \
  -e AGENT_ID="应用AgentId" \
  -e TO_USER="@all" \
  -e AUTH_TOKEN="可选的访问令牌" \
  blackheads/wechat_notify:latest
```

**方式二：docker compose（推荐 NAS 用户）**

```bash
cp .env.example .env   # 填写企业微信应用信息
docker compose up -d
```

启动后访问 `http://NAS_IP:2180/health`，返回 `{"status":"ok",...}` 即部署成功。

### 3️⃣ 发送第一条消息

```bash
# 纯文本
curl "http://NAS_IP:2180/notify/nas?title=NAS告警&info=磁盘温度过高&type=text"

# 文本卡片（带跳转链接）
curl "http://NAS_IP:2180/notify/nas?title=NAS告警&info=磁盘温度过高&type=textCard"

# POST 表单（参数也可以放在 body 里）
curl -X POST "http://NAS_IP:2180/notify/nas" \
  -d "title=NAS告警" -d "info=磁盘温度过高" -d "type=text"
```

手机微信收到消息即表示全链路打通 🎉

## 📲 群晖 NAS 配置教程

1. **拉取镜像**：在群晖 Docker 套件中注册表中搜索 `wechat_notify`，或使用 `docker pull blackheads/wechat_notify:latest`；建议固定版本号（如 `1.1.0`），`latest` 指向最新发布版本。
2. **配置短信服务商**：控制面板 → 通知设置 → 短信 → 新增短信服务商。

   <img src="pic/step-1.png" width="640px" alt="群晖通知设置">

3. **填写测试地址**：名称随意，测试网址填入 `http://NAS_IP:2180/notify/nas?title=title&info=hello world&type=text`。

   <img src="pic/step-2.png" width="640px" alt="群晖短信服务商配置">

> 若启用了 `AUTH_TOKEN`，地址末尾追加 `&token=你的令牌` 即可。
> 历史版本中的 `type='text'`（带引号）写法仍然兼容，会自动去除引号。

## ⚙️ 环境变量

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `CORP_ID` | ✅ | - | 企业 ID |
| `CORP_SECRET` | ✅ | - | 自建应用 Secret |
| `AGENT_ID` | ✅ | - | 自建应用 AgentId |
| `TO_USER` | ❌ | `@all` | 默认接收人，成员 UserID 用 `\|` 分隔，`@all` 为全部 |
| `AUTHOR` | ❌ | `NAS 通知` | 图文消息作者（`type=html` 时使用） |
| `URL` | ❌ | `https://work.weixin.qq.com/` | 消息点击跳转链接 |
| `THUMB_ID` | ❌ | - | 图文消息缩略图 `media_id`（`type=html` 必填） |
| `AUTH_TOKEN` | ❌ | - | 访问令牌：配置后通知接口必须携带（建议开启，尤其映射到公网时） |
| `PORT` | ❌ | `80` | 容器内监听端口 |
| `LOG_LEVEL` | ❌ | `info` | 日志级别：`debug` / `info` / `warn` / `error` |

> 完整示例见 [.env.example](.env.example)。

## 📡 API 文档

### `GET | POST /notify/nas`

发送一条企业微信应用消息。参数可以放在 query string，也可以放在 `application/x-www-form-urlencoded` 或 JSON body 中。

| 参数 | 必填 | 说明 |
| :--- | :---: | :--- |
| `title` | ⚠️ | 通知标题；`title` 与 `info` 至少传一个 |
| `info` | ⚠️ | 通知正文；也可用 `content` 作为别名 |
| `type` | ❌ | `text` / `textCard` / `html`（大小写不敏感）。未指定时：配置了 `THUMB_ID` 用 `html`，否则用 `text` |
| `toUser` | ❌ | 本次请求的接收人，覆盖 `TO_USER`（也支持 `to_user` / `touser`） |
| `token` | ❌ | 配置 `AUTH_TOKEN` 后必填；也可用请求头 `X-Auth-Token` 或 `Authorization: Bearer <token>` |

**成功响应（HTTP 200）**

```json
{ "code": 200, "data": { "success": true, "msg": "Msg send!" } }
```

**失败响应**

| HTTP 状态码 | 含义 | 响应示例 |
| :--- | :--- | :--- |
| `400` | 参数错误（缺少 title/info、type 不支持、html 缺少 THUMB_ID） | `{"code":400,"data":{"success":false,"msg":"缺少必需参数：title 或 info"}}` |
| `401` | 已启用 `AUTH_TOKEN` 但令牌缺失/错误 | `{"code":401,"data":{"success":false,"msg":"未授权：token 缺失或不正确"}}` |
| `502` | 企业微信接口返回错误（含 errcode） | `{"code":502,"data":{"success":false,"msg":"获取 access_token 失败：40013 invalid corpid","errcode":40013}}` |

### `GET /health`

健康检查（供 Docker `HEALTHCHECK` / 负载均衡探活），无需鉴权：

```json
{ "status": "ok", "name": "wechat-notify", "version": "1.1.0", "uptimeSeconds": 42, "timestamp": "2026-12-08T15:00:00.000Z" }
```

### `GET /`

返回服务基本信息与可用接口列表。

## 📨 消息类型说明

| type | 企业微信 msgtype | 说明 | 备注 |
| :--- | :--- | :--- | :--- |
| `text` | `text` | 纯文本，标题与正文会拼接发送 | 内容上限 2048 字节，超出自动截断 |
| `textCard` | `textcard` | 标题 + 描述 + 跳转按钮 | 适合告警类通知，标题/描述超长会截断 |
| `html` | `mpnews` | 图文消息，支持换行、跳转链接 | 必须配置 `THUMB_ID`，且需要企业微信应用有图文消息权限 |

## 🖥️ 本地开发

环境要求：**Node.js ≥ 20**（推荐 22/24）。

```bash
git clone https://github.com/ispace-top/WeChatNotify.git
cd WeChatNotify
npm ci

cp .env.example .env   # 填写企业微信应用信息
npm run dev            # 开发模式（自动读取 .env、修改后自动重启）

npm run typecheck      # TypeScript 类型检查
npm test               # 运行单元测试
npm run build && npm start   # 编译并启动生产版本
```

项目结构：

```
WeChatNotify/
├── src/
│   ├── main.ts        # 启动入口：加载配置、监听端口、优雅退出
│   ├── app.ts         # Express 应用与路由（可被测试直接引用）
│   ├── config.ts      # 环境变量解析与校验
│   ├── messages.ts    # 参数解析 / 消息体构建 / 字节截断
│   ├── wechat.ts      # 企业微信客户端（token 缓存、重试、错误映射）
│   ├── logger.ts      # 分级日志
│   └── errors.ts      # 错误类型
├── test/              # Vitest 单元测试（48 个）
├── docs/banner.svg    # README 头图
├── Dockerfile         # 多阶段构建（非 root 运行）
└── docker-compose.yml # NAS Compose 部署示例
```

## 🔧 CI/CD 与镜像发布

| 工作流 | 触发 | 内容 |
| :--- | :--- | :--- |
| [`ci.yml`](.github/workflows/ci.yml) | push `main` / PR | 类型检查 + 单元测试 + 编译 |
| [`docker-image.yml`](.github/workflows/docker-image.yml) | 推送 `v*` tag / 手动触发 | 构建并推送 `amd64` + `arm64` 多架构镜像到 Docker Hub |

发布新版本：

```bash
# 1. 修改 package.json / CHANGELOG.md 中的版本号
# 2. 打 tag 并推送，工作流会自动构建多架构镜像
git tag v1.2.0
git push origin v1.2.0
# 3. 在 GitHub 上创建 Release（可选，仅用于记录更新说明）
gh release create v1.2.0 --generate-notes
```

## ❓ 常见问题

<details>
<summary><b>收不到消息？</b></summary>

1. 先访问 `http://NAS_IP:2180/health` 确认服务存活；
2. 用 `curl` 直接请求一次，看响应里的 `errcode`（见下表），不要只看 NAS 是否提示成功；
3. 确认接收人 `UserID` 正确（是企业微信「账号」，不是昵称/手机号），且成员在应用**可见范围**内；
4. 查看容器日志：`docker logs -f wechat-notify`。
</details>

<details>
<summary><b>常见企业微信错误码</b></summary>

| errcode | 含义 | 处理方式 |
| :--- | :--- | :--- |
| `40001` | 不合法的 Secret / 凭据 | 检查 `CORP_SECRET` 是否为当前应用的 Secret |
| `40013` | 不合法的企业 ID | 检查 `CORP_ID` |
| `40014` | 不合法的 access_token | 一般会自动刷新重试；持续出现请检查服务器时间 |
| `40056` | 不合法的 AgentId | 检查 `AGENT_ID` 是否为数字且属于该应用 |
| `42001` | access_token 已过期 | 本项目会自动刷新并重试一次 |
| `45009` | 接口调用超过频率限制 | 降低发送频率；本项目已缓存 token 以减少调用 |
| `60020` | 请求 IP 不在企业可信 IP 中 | 应用详情 → 企业可信IP，加入 NAS 公网出口 IP |
| `81013` | 接收人无效 / 不在应用可见范围 | 检查 `TO_USER` 与应用的可见范围 |
| `40007` / `40008` | media_id / 消息类型不合法 | `type=html` 时确认 `THUMB_ID` 正确 |

> 错误码以[企业微信官方文档](https://developer.work.weixin.qq.com/document/path/90313)为准，可用[官方排查工具](https://open.work.weixin.qq.com/devtool/query)查询。
</details>

<details>
<summary><b>NAS 上「测试」提示成功，但手机没收到？</b></summary>

旧版本在发送失败时也返回 HTTP 200。新版本已修复：企业微信返回错误时会返回 `502` 并在响应体中带上 `errcode`。请更新到 v1.1.0 及以上。
</details>

<details>
<summary><b>能在公网直接暴露吗？</b></summary>

不建议。默认无鉴权，任何能访问该端口的人都能用你的企业微信发消息。若必须暴露，请务必配置 `AUTH_TOKEN`，并放在反向代理 / VPN 之后，同时限制来源 IP。
</details>

<details>
<summary><b>html（图文）消息报 40007 / 40008？</b></summary>

`mpnews` 消息必须提供 `thumb_media_id`（对应 `THUMB_ID`），且素材需属于当前应用。也可以直接改用 `text` 或 `textCard`。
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
- 如果这个项目帮你省下了短信费，欢迎点个 **⭐ Star** 支持一下！

## 📄 License

基于 [ISC License](LICENSE) 开源。

---

<div align="center">
  <sub>Made with 💚 by <a href="https://github.com/ispace-top">ispace-top</a> · 把每一台旧设备都用起来</sub>
</div>
