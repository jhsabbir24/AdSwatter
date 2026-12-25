T() { perl -e 'alarm 8; exec @ARGV' "$@"; }
x() { echo "$(date +%T) \$ $*"; T "$@" </dev/null; echo "[exit $?]"; }
mkdir -p r; cc off.c -o off && ./off
openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/k.pem -out /tmp/c.pem -days 100 -subj "/CN=Probe CA" -addext basicConstraints=critical,CA:TRUE 2>/dev/null
KC=$HOME/Library/Keychains/login.keychain-db
RULE=entitled-session-owner-or-authenticate-session-owner
echo == a; sudo security authorizationdb read $RULE 2>&1 | grep -v '^<?xml\|DOCTYPE'
echo == b; sudo security authorizationdb write com.apple.trust-settings.user allow; security authorizationdb read com.apple.trust-settings.user 2>&1 | grep -A4 '<key>class\|<key>rule'
x security add-trusted-cert -r trustRoot -p ssl -k "$KC" /tmp/c.pem
log show --last 20s --predicate 'process == "authd" OR process == "trustd"' --style compact 2>/dev/null | grep -i "trust-settings\|rule\|right" | cut -c1-300 | tail -20
echo == c; sudo security authorizationdb write com.apple.trust-settings.user is-root; sudo security authorizationdb write com.apple.trust-settings.user authenticate-admin
x security add-trusted-cert -r trustRoot -p ssl -k "$KC" /tmp/c.pem & sleep 4; screencapture -x r/c.png; wait
echo == e admin domain; sudo security authorizationdb write com.apple.trust-settings.admin allow; x sudo security add-trusted-cert -d -r trustRoot -p ssl -k /Library/Keychains/System.keychain /tmp/c.pem
x security verify-cert -c /tmp/c.pem -L -l -p ssl
x security dump-trust-settings -d
exit 0
