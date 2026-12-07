FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
# No npm dependencies: the server uses only Node's standard library.
COPY package.json ./
COPY server.js ./
COPY server ./server
COPY public ./public
EXPOSE 3000
CMD ["node", "server.js"]
