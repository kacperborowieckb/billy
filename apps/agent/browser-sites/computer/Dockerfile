FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg xvfb socat fonts-liberation fonts-noto-core fonts-noto-color-emoji dbus \
 && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google.gpg \
 && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends google-chrome-stable \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home billy
COPY start-chrome.sh /start-chrome.sh
RUN chmod +x /start-chrome.sh
ENV TZ=Europe/Warsaw DISPLAY=:99 LANGUAGE=pl
EXPOSE 8080
CMD ["/start-chrome.sh"]
