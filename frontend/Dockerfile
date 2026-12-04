FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000

# Container de desenvolvimento: o código real chega pelo bind mount do docker-compose.
CMD ["npm", "run", "dev", "--", "-H", "0.0.0.0"]
