# Build context: repository root (needs ../shared)
# Debian (glibc) build stage: on ARM hosts the Alpine/musl Rollup build fails with "Code is nested too deeply".
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY shared ./shared
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci --no-audit --no-fund
COPY frontend ./frontend
RUN cd frontend && npm run build

FROM nginx:1.27-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
