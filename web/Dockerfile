# The web app for Cloud Run: the Vite build served as static files by nginx. Build it from the
# repository root:
#   docker build -f web/Dockerfile -t pantry-web .
# NODE_IMAGE lets a build swap the base image; the default is what Cloud Build uses.
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci

COPY web web
RUN npm run build -w web

FROM nginx:alpine
# nginx fills in the template from PORT and API_URL when the container starts.
COPY web/nginx/default.conf.template /etc/nginx/templates/default.conf.template
# Derives API_HOST from API_URL before the template is filled in (see the file).
COPY web/nginx/15-api-host.envsh /docker-entrypoint.d/15-api-host.envsh
RUN chmod +x /docker-entrypoint.d/15-api-host.envsh
COPY --from=build /app/web/dist /usr/share/nginx/html

# Cloud Run sets PORT to 8080 anyway; this is the local default.
ENV PORT=8080
EXPOSE 8080
