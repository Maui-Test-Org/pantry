# The API image for Cloud Run (and any other container host). Build it from the repository root:
#   docker build -f api/Dockerfile -t pantry-api .
# NODE_IMAGE lets a build swap the base image; the default is what Cloud Build uses.
ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}
WORKDIR /app

# Install dependencies first so Docker reuses this layer until a package.json changes.
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci

COPY api api
RUN npm run build -w api \
  && npm prune --omit=dev

# Cloud Run sets PORT (8080); HOST must be 0.0.0.0 to be reachable from outside the container.
ENV HOST=0.0.0.0 PORT=8080
EXPOSE 8080
CMD ["node", "api/dist/server.js"]
