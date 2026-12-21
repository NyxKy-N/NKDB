FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY next/package*.json next/
COPY desktop/package*.json desktop/
COPY tools/collab/package*.json tools/collab/
RUN npm ci --prefix tools/collab --ignore-scripts --no-audit --no-fund && npm ci --prefix next --no-audit --no-fund && npm ci --prefix desktop --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm --prefix next run build

FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
RUN mkdir -p /data && chown node:node /data
COPY docker/package*.json /srv/
RUN cd /srv && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY docker/server.cjs docker/webdav.cjs docker/workspace.cjs docker/private-server.cjs /srv/
COPY --from=build /src/next/dist/ /srv/deepdb/
USER node
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
CMD ["node","/srv/server.cjs"]
