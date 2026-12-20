FROM python:3.12-slim
WORKDIR /app
COPY server.py bot.py index.html app.js ui53.js effects53.js style.css ./
ENV PORT=8000
EXPOSE 8000
CMD ["python", "server.py"]
