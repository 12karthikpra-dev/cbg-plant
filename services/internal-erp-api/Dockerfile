FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
COPY packages ./packages
COPY services/industrial-integration ./services/industrial-integration
COPY services/internal-erp-api ./services/internal-erp-api
COPY databases ./databases
RUN npm ci --omit=dev
EXPOSE 4002
CMD ["npm", "--workspace=services/internal-erp-api", "run", "start"]
