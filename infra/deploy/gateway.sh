#!/usr/bin/env bash
port_for() { [[ "$1" == blue ]] && printf '%s' "$BLUE_PORT" || printf '%s' "$GREEN_PORT"; }
wait_gateway() {
  local attempt
  for attempt in {1..30}; do
    if curl --fail --silent --max-time 2 "http://127.0.0.1:$GATEWAY_PORT/api/health" >/dev/null; then return 0; fi
    sleep 1
  done
  echo 'Gateway did not become ready within bounded startup attempts.' >&2
  return 69
}
set_route() {
  [[ "$1" =~ ^(blue|green)$ ]] || return 64
  ln -sfn "routes/$1" "$GATEWAY_DIR/current.next"
  mv -Tf "$GATEWAY_DIR/current.next" "$GATEWAY_DIR/current"
}
prepare_gateway() {
  mkdir -p "$GATEWAY_DIR/routes/blue" "$GATEWAY_DIR/routes/green" "$GATEWAY_DIR/assets/_next/static"
  touch "$GATEWAY_DIR/routes/blue/blue" "$GATEWAY_DIR/routes/green/green"
  cat > "$scratch/Caddyfile" <<EOF
{
 admin off
 auto_https off
 persist_config off
}
http://:$GATEWAY_PORT {
 bind 127.0.0.1
 handle /_next/static/* {
  root * /etc/utas/assets
  header Cache-Control "public, max-age=31536000, immutable"
  file_server
 }
 @blue file {
  root /etc/utas/current
  try_files blue
 }
 handle @blue {
  reverse_proxy 127.0.0.1:$BLUE_PORT
 }
 handle {
  reverse_proxy 127.0.0.1:$GREEN_PORT
 }
}
EOF
  if [[ -f "$GATEWAY_DIR/Caddyfile" ]]; then
    cmp -s "$scratch/Caddyfile" "$GATEWAY_DIR/Caddyfile" || { echo 'Gateway config changed; planned gateway maintenance required.' >&2; return 78; }
  else install -m 600 "$scratch/Caddyfile" "$GATEWAY_DIR/Caddyfile"; fi
  docker compose -p utas-gateway-validation -f "$ops/gateway.compose.yaml" run --rm --no-deps \
    gateway caddy validate --config /etc/utas/Caddyfile --adapter caddyfile
}
