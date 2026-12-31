FROM node:24-slim
# Turns a browser recording into the H.264 MP4 that IRIS 5 Gaze needs.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json server.mjs signspeak.mjs lines.mjs convert.mjs ./
COPY data ./data
COPY public ./public
ENV NODE_ENV=production
USER node
CMD ["node", "server.mjs"]
