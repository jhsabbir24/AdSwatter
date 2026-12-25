T() { perl -e 'alarm 25; exec @ARGV' "$@"; }
x() { echo "$(date +%T) \$ $*"; T "$@" </dev/null; echo "[exit $?]"; }
mkdir -p r; S=Ethernet
python3 p.py > proxy.log 2>&1 &
sleep 1; networksetup -setautoproxyurl "$S" http://127.0.0.1:18450/proxy.pac; sleep 1
netstat -anv -p tcp | sed -n 2p
T open -a Safari https://example.com/safari; sleep 12; screencapture -x r/safari.png
('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' --no-first-run --user-data-dir=/tmp/cp https://example.org/chrome >/dev/null 2>&1 &) ; sleep 8
grep -E "example|smoot|apple.com" proxy.log | cut -c1-1800 | head -14
networksetup -setautoproxystate "$S" off; pkill Safari; pkill 'Google Chrome'
echo == cert
sudo dscl . -passwd /Users/runner probe-pass; echo "passwd $?"
openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/k.pem -out /tmp/c.pem -days 100 -subj "/CN=Probe CA" -addext basicConstraints=critical,CA:TRUE 2>/dev/null
KC=$HOME/Library/Keychains/login.keychain-db
try() { ( sleep 4; screencapture -x r/$1-a.png; T osascript -e 'tell application "System Events" to keystroke "probe-pass"' -e 'delay 1' -e 'tell application "System Events" to key code 36'; echo "osascript $?"; sleep 2; screencapture -x r/$1-b.png ) & x "${@:2}"; wait %2 2>/dev/null; sleep 1; }
try add security add-trusted-cert -r trustRoot -p ssl -k "$KC" /tmp/c.pem
x security trust-settings-export /tmp/t.plist; cat /tmp/t.plist | head -50
x security verify-cert -c /tmp/c.pem -L -l -p ssl
try remove security remove-trusted-cert /tmp/c.pem
x security trust-settings-export /tmp/t.plist; cat /tmp/t.plist | head -50
kill %1; exit 0
