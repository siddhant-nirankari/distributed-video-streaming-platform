FROM node:22-alpine
WORKDIR /app

# Copy shared module
COPY shared ./shared
WORKDIR /app/shared
RUN npm install --omit=dev

# Copy sdk module into /app/sdk
WORKDIR /app
COPY sdk ./sdk

# Copy gateway service
WORKDIR /app/gateway
COPY gateway/package*.json ./
RUN npm install --omit=dev
COPY gateway ./

EXPOSE 3000
CMD ["node", "index.js"]