#!/bin/bash
# Una captura por escena en el simulador dado. Uso: capturas.sh <nombre> <tipo de iPhone> <app> <carpeta>
set -euo pipefail
name=$1 type=$2 app=$3 out=$4
id=com.smayta.transporte
runtime=$(xcrun simctl list runtimes -j | python3 -c "import json,sys; print([r['identifier'] for r in json.load(sys.stdin)['runtimes'] if r['isAvailable'] and r['platform']=='iOS'][-1])")
udid=$(xcrun simctl create "$name" "$type" "$runtime")
echo "$name: $type, $runtime"
xcrun simctl boot "$udid"
xcrun simctl bootstatus "$udid" -b >/dev/null
xcrun simctl install "$udid" "$app"
mkdir -p "$out"
echo "$udid" > "$out/$name.udid"
shot() { # escena espera archivo [argumentos]
    local scene=$1 wait=$2 file=$3; shift 3
    xcrun simctl terminate "$udid" $id 2>/dev/null || true
    if [ -n "$scene" ]; then set -- -escena "$scene" "$@"; fi
    xcrun simctl launch "$udid" $id "$@"
    sleep "$wait"
    xcrun simctl io "$udid" screenshot "$out/$name-$file.png"
}
# La primera es la app normal, recién instalada; las demás, la oferta.
shot '' 25 app-normal
shot es-pagado 20 es-pagado
shot es-efectivo-abierta 9 es-efectivo
shot fr-dz-efectivo 9 fr-dz-efectivo
shot ar-dz-efectivo 9 ar-dz-efectivo
shot ar-dz-efectivo 9 ar-dz-rtl -RCTI18nUtil_forceRTL YES
shot en-empresa-sintrafico 9 en-empresa
shot es-sinruta-sincuentas 9 es-sin-datos
shot es-pagado-oscuro 9 es-oscuro
xcrun simctl ui "$udid" content_size accessibility-large
shot es-efectivo 9 es-letra-grande
xcrun simctl ui "$udid" content_size large
