FROM node:24-bookworm-slim
LABEL io.utas-studio.queue-protocol="2"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT=3000
WORKDIR /app
COPY --chown=node:node runtime/ ./
USER node
HEALTHCHECK --interval=10s --timeout=6s --start-period=15s --retries=6 \
  CMD node -e 'fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "server.js"]
