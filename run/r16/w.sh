#!/bin/bash
# usage: w.sh x.js -> w_x.js
H="const BX=s=>V().find(b=>(b.innerText||'').trim()===s);"
(echo "{"; cat pre.js; echo "$H"; cat "$1"; echo "}") > "w_$1"
