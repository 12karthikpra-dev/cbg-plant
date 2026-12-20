FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
COPY packages ./packages
COPY services/business-data-exchange ./services/business-data-exchange
COPY databases ./databases
RUN npm ci --omit=dev
EXPOSE 4003
CMD ["npm", "--workspace=services/business-data-exchange", "run", "start"]
