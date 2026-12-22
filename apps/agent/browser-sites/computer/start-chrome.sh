#!/bin/sh
rm -f /tmp/.X99-lock /home/billy/profile/Singleton*
Xvfb :99 -screen 0 1366x900x24 -nolisten tcp &
socat TCP-LISTEN:8080,fork,reuseaddr,bind=0.0.0.0 TCP:127.0.0.1:9222 &
sleep 1
exec su billy -c 'exec google-chrome-stable \
  --disable-dev-shm-usage \
  --no-first-run \
  --no-default-browser-check \
  --remote-debugging-port=9222 \
  --user-data-dir=/home/billy/profile \
  --lang=pl-PL \
  --window-size=1366,900 \
  about:blank'
