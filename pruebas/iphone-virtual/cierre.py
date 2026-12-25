# Resume un informe de cierre de iOS (.ips): motivo y primeras funciones.
import json, sys
text = open(sys.argv[1]).read().split("\n", 1)[1]
r = json.loads(text)
print("motivo:", r.get("exception"), r.get("termination"), r.get("asi"))
frames = r.get("lastExceptionBacktrace") or r["threads"][r.get("faultingThread", 0)]["frames"]
for f in frames[:30]:
    print("  ", r["usedImages"][f["imageIndex"]].get("name"), f.get("symbol", hex(f.get("imageOffset", 0))))
