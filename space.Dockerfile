# Paste this as the Dockerfile of a Hugging Face Space (Docker, blank).
# It downloads the game from GitHub each time the Space is rebuilt.
FROM node:20
WORKDIR /app
ARG REBUILD=1
RUN git clone --depth 1 https://github.com/davinlie/jade-table-mahjong.git . && npm install --omit=dev
ENV PORT=7860
EXPOSE 7860
CMD ["node", "server.js"]
