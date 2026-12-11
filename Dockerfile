FROM node:22-alpine
WORKDIR /app
COPY . .
RUN mkdir -p /data
# Mount a persistent disk at /data to keep orders across restarts; without one this is temporary.
ENV DATA_FILE=/data/data.json TRUST_PROXY=1
EXPOSE 3000
CMD ["node","server.js"]
