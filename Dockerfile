# Money Timeline: build, run the unit tests, then a small image that serves the app with SQLite storage.
# The build stops when a calculation test fails, so a broken version never becomes an image.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY server ./server
COPY demos ./demos
COPY test/unit ./test/unit
COPY test/integration ./test/integration
# the e2e test run skips them here (SKIP_TESTS=1): it runs them on its own, at the same time
ARG SKIP_TESTS=
RUN node scripts/build.mjs && if [ -z "$SKIP_TESTS" ]; then node --test "test/unit/*.test.js" "test/integration/*.test.js"; fi

FROM node:24-alpine
WORKDIR /app
# sftp and sshpass for SFTP backups (the server runs the system sftp program)
RUN apk add --no-cache openssh-client sshpass
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data HOST=0.0.0.0
COPY package.json ./
COPY server ./server
# the cloud providers are shared with the page; the server loads them from here
COPY src/cloud.js ./src/cloud.js
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "server/server.mjs"]
