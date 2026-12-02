# syntax=docker/dockerfile:1

# Debian slim (glibc) is used instead of Alpine: the musl build fails while
# Rollup parses three's GLTFLoader ("Code is nested too deeply").
FROM node:20-bookworm-slim

WORKDIR /app

# Install the full dependency set: Vite is a devDependency but still needed to
# build and to serve the preview.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 5173 8787

CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]
