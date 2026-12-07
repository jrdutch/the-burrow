FROM oven/bun:1

# ffmpeg makes the Daily Burrow's moving-photo clips from Immich videos (server/modules/pensieve/motion.ts).
# It runs only when BURROW_FFMPEG=/usr/bin/ffmpeg is set and Immich is connected.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile

COPY . .
# A family's own house (data/house.local.json, gitignored) replaces the sample house's Map before the build.
RUN if [ -f data/house.local.json ]; then bun tools/house/build.ts data/house.local.json; fi
RUN bun run build && mkdir -p /app/var && chown -R bun:bun /app && chmod 0777 /app/var

ENV NODE_ENV=production
ENV BURROW_PORT=7780
ENV BURROW_HOST=0.0.0.0

EXPOSE 7780

VOLUME ["/app/var"]

USER bun

CMD ["sh", "-c", "mkdir -p /app/var && if [ ! -f /app/var/burrow.sqlite ]; then bun run seed; fi && exec bun start"]
