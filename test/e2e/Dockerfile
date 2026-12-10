FROM mcr.microsoft.com/playwright:v1.52.0-noble
WORKDIR /e2e
RUN npm init -y > /dev/null && npm install --no-audit --no-fund @playwright/test@1.52.0
COPY playwright.config.js ./
COPY src/engine.js ./src/engine.js
COPY src/vault.js ./src/vault.js
COPY src/hosts/phone-host.js ./src/hosts/phone-host.js
COPY test/e2e ./test/e2e
CMD ["npx", "playwright", "test"]
