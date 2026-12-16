FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public

RUN mkdir data && chown node:node data
USER node
EXPOSE 3000

HEALTHCHECK --interval=1m --timeout=5s CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-3000}/" || exit 1

CMD ["node", "src/server.js"]
