FROM node:20-slim

WORKDIR /app

# Copy shared library first (needed as a dependency)
COPY backend/shared/ ./backend/shared/

# Install shared deps and build
WORKDIR /app/backend/shared
RUN npm ci
RUN npx tsc

# Copy service code
WORKDIR /app
COPY backend/services/ingestion-service/ ./backend/services/ingestion-service/

# Install service deps and build
WORKDIR /app/backend/services/ingestion-service
RUN npm ci
RUN npx tsc

# Run
ENV PORT=8080
EXPOSE 8080
CMD ["node", "dist/index.js"]
