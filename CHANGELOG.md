# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## v1.2.0（2026-12）

### ✨ 新增
- **多通道支持**：企业微信应用、企业微信群机器人、钉钉、飞书、Telegram、Bark、PushDeer、Server酱，共 8 个渠道；可同时启用多个，消息并行发送。
- **Web 可视化控制台**（`/admin`）：Basic Auth 登录，勾选渠道并填写参数、一键发送测试消息、查看最近发送日志；保存后立即生效并持久化到配置文件（默认 `/data/config.json`）。
- **消息模板**：`TEMPLATE` 支持 `{{title}}` / `{{info}}` / `{{time}}` / `{{host}}` / `{{type}}`，可用字面量 `\n` 表示换行。
- **@ 提醒**：`at=user1,user2` / `at=all`，企业微信（应用 + 群机器人）与钉钉原生支持。
- **markdown 消息类型**：企业微信应用 / 群机器人、钉钉、飞书原生支持，其他渠道自动降级。
- **失败重试队列**：网络错误 / 5xx / 限流等可重试失败会进入内存队列，按指数退避自动重试（默认 3 次），接口返回 `202`。
- **告警去重**：`DEDUPE_WINDOW_SECONDS` 内相同内容只发送一次，避免告警风暴。
- **IP 限流**：滑动窗口限流（`RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_SECONDS`），超限返回 `429` + `Retry-After`。
- 渠道选择参数：请求可通过 `channels=` 指定本次发送的渠道（支持渠道别名）。
- 配置文件支持：`CONFIG_FILE` 可持久化渠道配置，文件优先级高于环境变量，`null` 可禁用渠道。

### 🛠️ 变更
- 重构为 `providers/`（渠道实现）+ `registry`（渠道注册表）+ `runtime`（热更新）+ `admin`（控制台）分层架构。
- 新增 `Runtime` 运行时，Web 控制台保存配置后无需重启容器。
- Docker 镜像新增 `/data` 卷、`CONFIG_FILE` 环境变量；`docker-compose.yml` 改用命名卷。
- 单元测试从 48 个增加到 **117 个**，覆盖 8 个渠道、重试队列、去重限流、配置合并与 Web 控制台。
- README 全面重写：渠道矩阵、Web 控制台截图、模板/重试/去重/限流说明、各平台配置提示与错误码 FAQ。

### 🔄 兼容性
- 原有环境变量（`CORP_ID` / `CORP_SECRET` / `AGENT_ID` / `TO_USER` 等）与接口参数完全兼容。
- 新增 `202` / `429` 状态码；`502` 响应体新增 `failures` 明细（原 `msg` 保留）。
- `type` 新增 `markdown`；未指定类型时行为与 v1.1.0 一致。

## v1.1.0（2026-12）

### 🐞 修复
- 修复 `type=text` / `type=textCard` 实际不会发送消息的问题（旧实现分支中提前 `return`）。
- 修复异步发送未 `await` 导致接口总是返回成功、失败无法感知的问题。
- 修复消息发送失败时仍返回 HTTP 200 的问题，现在按错误类型返回 400 / 502。
- 修复 `type='text'`（带引号）无法被识别的问题，并兼容大小写与 `mpnews` 别名。

### ✨ 新增
- `access_token` 缓存与并发合并（single-flight），token 失效（40001/40014/42001）自动刷新并重试一次。
- 支持 `POST /notify/nas`（表单 / JSON），参数可放在 query 或 body 中。
- 新增 `GET /health` 健康检查接口与 Docker `HEALTHCHECK`。
- 新增可选访问令牌 `AUTH_TOKEN`（支持 `?token=`、`X-Auth-Token`、`Authorization: Bearer`）。
- 新增 `toUser` 参数，可按请求覆盖接收人；`content` 可作为 `info` 的别名。
- 新增 `PORT`、`LOG_LEVEL` 环境变量；消息内容按企业微信限制自动截断（text 2048 字节）。
- 新增 46 个单元测试、`docker-compose.yml`、`.env.example`、多阶段 Dockerfile（非 root 运行）。

### 🛠️ 变更
- 重构为 `config` / `logger` / `errors` / `messages` / `wechat` / `app` / `main` 分层结构。
- 升级依赖：Express 5、Axios 1.x、Node 24；提交 `package-lock.json` 以保证构建可复现。
- 移除 `@types/*` 生产依赖、移除冗余的 `buildTest()`。

## v1.0.4（2024-04）
- ✨ 新增 `type` 参数，支持 text / textCard / html 三种消息类型。

## v1.0.3（2023-02）
- ✨ 修改镜像底包。
- 🐞 修复运行时报找不到 node module 的错误。

## v1.0.1（2022-12）
- ✨ 替换镜像底包，镜像体积从 335MB 缩减到 49MB。

## v1.0（2022-12）
- ✨ 首个版本：支持通过环境变量配置企业微信应用，NAS 通知转发到微信。
