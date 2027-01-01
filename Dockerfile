FROM node:24-alpine
RUN apk add --no-cache poppler-utils unzip
ENV SHORTLIST_CONTAINER=1
EXPOSE 8080
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --omit=dev
COPY *.js *.mjs *.html *.css ./
COPY assets assets
RUN npm run build
USER node
CMD ["node","server.mjs"]
