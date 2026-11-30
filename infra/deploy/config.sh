#!/usr/bin/env bash
# Parse data; never source private environment files as shell scripts.
site=${UTAS_DEPLOY_ROOT:-/var/www/utas-studio/prod}
RUNTIME_ENV_FILE="$site/shared/api.env"
MIGRATE_ENV_FILE="$site/shared/migrate.env"
POSTGRES_ENV_FILE="$site/shared/postgres.env"
COMPOSE_ENV_FILE="$site/shared/compose.env"
for file in "$RUNTIME_ENV_FILE" "$MIGRATE_ENV_FILE" "$POSTGRES_ENV_FILE" "$COMPOSE_ENV_FILE"; do
  [[ -f "$file" && ! -L "$file" && $(stat -c '%u' "$file") == "$(id -u)" ]] || exit 78
  permission=$(stat -c '%a' "$file"); (( (8#$permission & 077) == 0 )) || exit 78
done
unset GATEWAY_PORT BLUE_PORT GREEN_PORT DATABASE_PORT
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ -z "$line" || "$line" == \#* ]] && continue
  [[ "$line" =~ ^(GATEWAY_PORT|BLUE_PORT|GREEN_PORT|DATABASE_PORT)=([1-9][0-9]{3,4})$ ]] || exit 78
  key=${BASH_REMATCH[1]}; value=${BASH_REMATCH[2]}
  [[ ! -v "$key" ]] && (( value > 1023 && value <= 65535 )) || exit 78
  printf -v "$key" '%s' "$value"
done < "$COMPOSE_ENV_FILE"
[[ -n ${GATEWAY_PORT:-} && -n ${BLUE_PORT:-} && -n ${GREEN_PORT:-} && -n ${DATABASE_PORT:-} ]] || exit 78
[[ $(printf '%s\n' "$GATEWAY_PORT" "$BLUE_PORT" "$GREEN_PORT" "$DATABASE_PORT" | sort -u | wc -l) == 4 ]] || exit 78
export RUNTIME_ENV_FILE MIGRATE_ENV_FILE POSTGRES_ENV_FILE COMPOSE_ENV_FILE GATEWAY_PORT BLUE_PORT GREEN_PORT DATABASE_PORT
