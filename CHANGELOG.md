# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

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
