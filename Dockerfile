FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --omit=dev
COPY *.js *.mjs *.html *.css ./
COPY assets assets
RUN npm run build
USER node
CMD ["node","server.mjs"]
