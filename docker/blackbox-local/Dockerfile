FROM docker.io/softprobe/demo-ota:vercel-ai-blackbox@sha256:19e8a6af19fc573ef6d37c6187ff77d40ae36bbbdd3a70b1fa1e70af0a29e926 AS base

FROM maven:3.9-eclipse-temurin-21 AS ota-build
WORKDIR /workspace
COPY pom.xml ./pom.xml
COPY services/travel-ota/pom.xml ./services/travel-ota/pom.xml
COPY services/travel-ota/src ./services/travel-ota/src
RUN --mount=type=cache,target=/root/.m2 mvn -B -DskipTests -pl services/travel-ota -am package

FROM node:22-bookworm-slim AS sdk
WORKDIR /opt/agent
COPY --from=base /opt/agent/package*.json ./
RUN npm ci --omit=dev --ignore-scripts \
    && npm install --no-save --ignore-scripts ai@7.0.181 @ai-sdk/otel@1.0.181 \
       @softprobe/tracing@0.2.12 @softprobe/vercel-ai-sdk@0.2.12 @softprobe/web-record@0.2.12

FROM base
COPY --from=sdk /opt/agent/node_modules /opt/agent/node_modules
COPY --from=sdk /opt/agent/node_modules/@softprobe/web-record/dist/browser.js /opt/softprobe/web/web-record.js
COPY apps/chat-web/app.js /opt/chat-web/app.js
COPY --from=ota-build /workspace/services/travel-ota/target/travel-ota-1.0-SNAPSHOT.jar /app.jar
COPY agents/vercel-ai/server.mjs agents/vercel-ai/booking.mjs /opt/agent/
COPY contracts /opt/contracts
COPY docker/blackbox-local/seed-travel-agent.mjs /opt/demo/seed-travel-agent.mjs
COPY docker/blackbox-local/init-vercel-demo.mjs /opt/softprobe/node/init-vercel-ai.mjs
COPY docker/blackbox/10-blackbox.sh /etc/demo-ota/init.d/10-blackbox.sh
COPY docker/blackbox-local/configure-obi.mjs /opt/demo/configure-obi.mjs
COPY docker/blackbox/obi.yaml.template /opt/softprobe/obi.yaml.template
