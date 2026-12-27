export const installChromeScript = `set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl gnupg xvfb socat fonts-liberation fonts-noto-core fonts-noto-color-emoji dbus
curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google.gpg
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google.list
apt-get update
apt-get install -y --no-install-recommends google-chrome-stable
rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*
useradd --create-home billy
`;

export const startChromeScript = `export DISPLAY=:99
Xvfb :99 -screen 0 1366x900x24 -nolisten tcp &
socat TCP-LISTEN:8080,fork,reuseaddr,bind=0.0.0.0 TCP:127.0.0.1:9222 &
sleep 1
export LANGUAGE="\${BROWSER_LOCALE%%-*}"
exec su billy -c 'exec google-chrome-stable \\
  --disable-dev-shm-usage \\
  --no-first-run \\
  --no-default-browser-check \\
  --disable-features=Reporting \\
  --remote-debugging-port=9222 \\
  --user-data-dir="$HOME/profile" \\
  --lang="$BROWSER_LOCALE" \\
  --accept-lang="$BROWSER_LOCALE" \\
  --window-size=1366,900 \\
  about:blank'
`;
