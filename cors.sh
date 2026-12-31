U=https://api.heigit.org/openrouteservice/v2/matrix/driving-car
O=https://s0532296603-bit.github.io
echo "INFO preflight"; curl -s -D - -o /dev/null -X OPTIONS $U -H "Origin: $O" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,content-type" | grep -iE "^HTTP|access-control" | sed 's/^/INFO /'
echo "INFO post with a fake key"; curl -s -D - -X POST $U -H "Origin: $O" -H "Authorization: fake" -H "Content-Type: application/json" -d '{"locations":[[34.78,32.08],[34.76,32.06]],"metrics":["duration","distance"]}' | grep -iE "^HTTP|access-control|error|\{" | sed 's/^/INFO /'
