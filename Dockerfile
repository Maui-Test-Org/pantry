# One image for both the API and the web app; docker-compose.yml picks what each runs.
FROM node:22-alpine
WORKDIR /app

# Install dependencies first so Docker reuses this layer until a package.json changes.
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci

COPY . .
RUN npm run build -w api
