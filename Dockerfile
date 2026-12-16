FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public
# Files copied to a NAS are often owner-only; the non-root user still has to read them.
RUN chmod -R a+rX /app

RUN mkdir data && chown node:node data
USER node
EXPOSE 3000

HEALTHCHECK --interval=1m --timeout=5s CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-3000}/" || exit 1

CMD ["node", "src/server.js"]
