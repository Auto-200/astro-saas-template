FROM public.ecr.aws/docker/library/node:20-alpine

WORKDIR /app

COPY tsconfig.base.json ./tsconfig.base.json
COPY web/package.json ./web/package.json
COPY packages ./packages

RUN cd packages/db && npm install --omit=dev
RUN cd web && npm install

COPY web ./web

WORKDIR /app/web

EXPOSE 4321

CMD ["npm", "run", "dev"]
