FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_FILE=/app/data/db.json

COPY package.json ./
COPY libs ./libs
COPY backend ./backend
COPY clients/web ./clients/web

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "backend/api-gateway/server.js"]
