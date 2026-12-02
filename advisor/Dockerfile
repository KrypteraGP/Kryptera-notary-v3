# Kryptera Advisor — modo servidor HTTP local. Sin dependencias: no hay `npm install`.
FROM node:22-alpine

ENV NODE_ENV=production \
    KRYPTERA_HOST=0.0.0.0 \
    KRYPTERA_PORT=4040 \
    WORKSPACE_ROOT=/workspace

WORKDIR /app
COPY --chown=node:node package.json cli.js advisor.js sandbox.js license.js state-store.js mcp-proxy.js server.js ./

# El workspace se monta como volumen (solo lectura es suficiente: el Advisor nunca escribe en disco).
RUN mkdir -p /workspace && chown node:node /workspace
USER node

EXPOSE 4040
HEALTHCHECK --interval=30s --timeout=3s --start-period=3s \
  CMD node -e "fetch('http://127.0.0.1:4040/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "cli.js", "--http"]

# Uso (publica SOLO en loopback del host):
#   docker build -t kryptera-advisor .
#   docker run --rm -p 127.0.0.1:4040:4040 -v "$PWD":/workspace:ro \
#     -e KRYPTERA_LICENSE="$KRYPTERA_LICENSE" kryptera-advisor
