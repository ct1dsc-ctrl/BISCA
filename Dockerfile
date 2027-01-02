FROM python:3.12-slim
WORKDIR /app
COPY server.py bot.py expert.py index.html app.js ui53.js effects53.js style.css locales55.js enhancements55.js callBackup.js callRelay.js voiceFrames.js call55.js recovery.py extras58.js review58.js table58.js riffle.mp3 gather.mp3 applause.mp3 boo.mp3 ./
ENV PORT=8000
EXPOSE 8000
CMD ["python", "server.py"]
