FROM public.ecr.aws/docker/library/node:20

WORKDIR /app

RUN npm install -g bun@1.1.29

COPY api/package.json ./api/package.json
COPY packages ./packages

RUN cd packages/db && npm install --omit=dev
RUN cd api && npm install

COPY api ./api

WORKDIR /app/api

EXPOSE 3000

CMD ["bun", "src/index.ts"]
