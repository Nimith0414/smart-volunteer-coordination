FROM node:20-slim

WORKDIR /app

# Copy shared library first
COPY backend/shared/ ./backend/shared/
WORKDIR /app/backend/shared
RUN npm ci
RUN npx tsc

# Copy service code
WORKDIR /app
COPY backend/services/volunteer-service/ ./backend/services/volunteer-service/
WORKDIR /app/backend/services/volunteer-service
RUN npm ci
RUN npx tsc

ENV PORT=8080
EXPOSE 8080
CMD ["node", "dist/index.js"]
