FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production
ENV CLOUD_CONTROL_PLANE_HOST=0.0.0.0
ENV CLOUD_CONTROL_PLANE_PORT=4180
ENV CLOUD_CONTROL_PLANE_STORAGE=postgres

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY cloud-control-plane ./cloud-control-plane
COPY packages ./packages
COPY deploy/control-plane/entrypoint.cjs ./deploy/control-plane/entrypoint.cjs

EXPOSE 4180

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:4180/api/control-plane/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "deploy/control-plane/entrypoint.cjs"]
