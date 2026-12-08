# ---------- 构建阶段：安装依赖并编译 TypeScript ----------
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---------- 运行阶段：只保留生产依赖与编译产物 ----------
FROM node:24-alpine AS runtime

ENV NODE_ENV=production \
    PORT=80 \
    LOG_LEVEL=info \
    CONFIG_FILE=/data/config.json

WORKDIR /app

# 允许非 root 用户（node）绑定 80 端口；/data 用于持久化 Web 控制台保存的配置
RUN apk add --no-cache libcap \
    && setcap cap_net_bind_service=+ep "$(command -v node)" \
    && mkdir -p /data \
    && chown node:node /data

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build

USER node
EXPOSE 80
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||80)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "build/main.js"]
