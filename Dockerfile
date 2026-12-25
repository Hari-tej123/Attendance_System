FROM node:26-slim
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit
COPY backend/ ./
COPY frontend/ /app/frontend/
USER node
EXPOSE 3000
CMD ["sh", "-c", "node scripts/migrate.js && exec node src/server.js"]
