FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
RUN mkdir -p /data && chown node:node /data
COPY docker/server.cjs /srv/server.cjs
COPY index.html sw.js webmanifest.json README.md /srv/deepdb/
COPY assets /srv/deepdb/assets
USER node
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
CMD ["node","/srv/server.cjs"]
