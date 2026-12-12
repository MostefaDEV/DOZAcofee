FROM node:22-alpine
WORKDIR /app
COPY . .
RUN mkdir -p /data
# Render runs this as a Docker service. Mount a disk at /data to keep orders across restarts.
ENV DATA_FILE=/data/data.json TRUST_PROXY=1
EXPOSE 3000
CMD ["node","server.js"]
