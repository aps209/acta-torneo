# Acta de torneo: web estática servida con nginx.
# Coolify pone el https delante (Traefik/Caddy); el contenedor solo escucha en el puerto 80.
FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf

WORKDIR /usr/share/nginx/html
RUN rm -rf ./*
COPY index.html manifest.webmanifest sw.js ./
COPY css ./css
COPY js ./js
COPY fonts ./fonts
COPY icons ./icons
COPY vendor ./vendor

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1/ || exit 1
