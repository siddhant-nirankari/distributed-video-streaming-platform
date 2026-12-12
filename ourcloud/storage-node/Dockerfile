FROM node:22-alpine
WORKDIR /app

# Copy shared module (if referenced)
COPY shared ./shared
WORKDIR /app/shared
RUN npm install --omit=dev

# Copy storage-node
WORKDIR /app/ourcloud/storage-node
COPY ourcloud/storage-node/package*.json ./
RUN npm install --omit=dev
COPY ourcloud/storage-node ./

EXPOSE 7001
CMD ["node", "index.js"]