FROM node:22-alpine

# Install FFmpeg for HLS transcoding & thumbnail generation
RUN apk add --no-cache ffmpeg

WORKDIR /app

# Copy shared module
COPY shared ./shared
WORKDIR /app/shared
RUN npm install --omit=dev

# Copy processing-worker
WORKDIR /app/processing-worker
COPY processing-worker/package*.json ./
RUN npm install --omit=dev
COPY processing-worker ./

RUN mkdir -p /app/processing-worker/work
CMD ["node", "index.js"]