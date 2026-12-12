FROM node:22-alpine
WORKDIR /app

# Copy shared module
COPY shared ./shared
WORKDIR /app/shared
RUN npm install --omit=dev

# Copy maintenance worker
WORKDIR /app/maintenance
COPY maintenance/package*.json ./
RUN npm install --omit=dev
COPY maintenance ./

CMD ["node", "index.js"]