FROM nginx:alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY index.html /srv/deepdb/
COPY assets /srv/deepdb/assets
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
ENTRYPOINT ["nginx","-g","daemon off;"]
