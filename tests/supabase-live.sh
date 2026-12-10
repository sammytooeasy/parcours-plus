#!/usr/bin/env bash
# Live checks against the hackathon Supabase project using only the public key (no service role).
set -u
URL=$(grep -o 'https://[a-z]*\.supabase\.co' js/config.js); KEY=$(grep -o 'sb_publishable_[A-Za-z0-9_-]*' js/config.js)
PW=$(grep -o 'Demo-[A-Za-z0-9_-]*' js/config.js | head -1)
pass=0; failn=0; check(){ if [ "$2" = "$3" ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 (got '$2', want '$3')"; failn=$((failn+1)); fi; }
anon=$(curl -s -o /dev/null -w '%{http_code}' "$URL/rest/v1/strategies?select=*" -H "apikey: $KEY")
check "anon cannot read strategies" "$anon" "401"
anonw=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/rest/v1/workspaces" -H "apikey: $KEY" -H 'Content-Type: application/json' -d '{"name":"x"}')
check "anon cannot create workspace" "$anonw" "401"
tok=$(curl -s "$URL/auth/v1/token?grant_type=password" -H "apikey: $KEY" -H 'Content-Type: application/json' -d "{\"email\":\"student.demo@parcoursplus.example\",\"password\":\"$PW\"}" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("access_token",""))')
check "demo student can sign in" "$([ -n "$tok" ] && echo yes)" "yes"
n=$(curl -s "$URL/rest/v1/strategies?select=dream_school" -H "apikey: $KEY" -H "Authorization: Bearer $tok" | python3 -c 'import sys,json;print(len(json.load(sys.stdin)))')
check "student sees exactly one strategy" "$n" "1"
bad=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/rest/v1/wishlist_items" -H "apikey: $KEY" -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' -d '{"workspace_id":"00000000-0000-0000-0000-000000000000","choice_id":"x","name":"x","tier":"aligned"}')
check "student cannot write into foreign workspace" "$bad" "403"
echo "passed=$pass failed=$failn"; [ $failn -eq 0 ]
