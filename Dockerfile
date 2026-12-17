FROM node:24-alpine AS b
WORKDIR /app
COPY package.server.json ./package.json
COPY package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts
COPY src ./src
COPY quantum-kit ./quantum-kit
RUN npx tsc && echo '{"type":"commonjs"}' > dist/package.json

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV EHRKAN_REQUIRED=1
ENV AKORE_REQUIRED=1
ENV AKORE_MCP_SOCK=/run/akore/mcp.sock
COPY package.server.json ./package.json
COPY package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=b /app/dist ./dist
COPY quantum-kit ./quantum-kit
COPY src/lua ./src/lua
COPY public ./public
COPY spec/vectors-v3.json ./spec/vectors-v3.json
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","dist/server.js"]
