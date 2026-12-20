FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY packages/shared-schemas ./packages/shared-schemas
COPY apps/web ./apps/web
RUN npm ci
RUN npm --workspace=apps/web run build

FROM nginx:1.27-alpine
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
RUN printf 'server { listen 80; location / { root /usr/share/nginx/html; try_files $uri /index.html; } }\n' > /etc/nginx/conf.d/default.conf
EXPOSE 80
