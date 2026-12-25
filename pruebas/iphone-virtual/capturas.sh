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
failed=0
shot() { # escena espera archivo [argumentos]
    local scene=$1 wait=$2 file=$3; shift 3
    xcrun simctl terminate "$udid" $id 2>/dev/null || true
    if [ -n "$scene" ]; then set -- -escena "$scene" "$@"; fi
    local pid; pid=$(xcrun simctl launch "$udid" $id "$@" | sed 's/.*: //')
    sleep "$wait"
    if ! kill -0 "$pid" 2>/dev/null; then
        echo "::error::$name-$file: la app se cerró sola"
        xcrun simctl spawn "$udid" log show --last 2m --style compact --predicate 'process == "NavigatorApp" AND (messageType == error OR messageType == fault OR subsystem CONTAINS "react")' | tail -25 | cut -c1-1500
        ls -t ~/Library/Logs/DiagnosticReports/NavigatorApp* 2>/dev/null | head -1 | xargs -I{} python3 pruebas/iphone-virtual/cierre.py {} || true
        failed=1; [ "$file" = es-pagado ] && exit 1
        return
    fi
    xcrun simctl io "$udid" screenshot "$out/$name-$file.png"
}
# Sin la app normal: el perfil de pruebas va sin clave de Fleetbase y, sin ella, se cierra.
shot es-pagado 25 es-pagado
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
exit $failed
