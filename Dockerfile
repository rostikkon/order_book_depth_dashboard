FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/

RUN npm ci \
    && cd server && npm ci \
    && cd ../client && npm ci

COPY . .

EXPOSE 3001 5173

CMD ["npm", "run", "dev"]
