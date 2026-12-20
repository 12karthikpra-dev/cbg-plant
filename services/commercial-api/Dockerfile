FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
COPY packages ./packages
COPY services/commercial-api ./services/commercial-api
COPY databases ./databases
RUN npm ci --omit=dev
EXPOSE 4001
CMD ["npm", "--workspace=services/commercial-api", "run", "start"]
