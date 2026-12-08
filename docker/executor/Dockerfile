# The executor: the only service with the Docker socket. Node builtins only, run with type stripping.
FROM node:22-alpine
RUN apk add --no-cache docker-cli
WORKDIR /opt/executor
COPY shared/ ./shared/
COPY executor/src/ ./executor/src/
ENV NODE_ENV=production
EXPOSE 3100
HEALTHCHECK --interval=5s --timeout=10s --start-period=10s --retries=12 \
  CMD node -e "fetch('http://127.0.0.1:3100/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "executor/src/server.ts"]
