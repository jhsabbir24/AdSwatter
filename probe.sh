T() { perl -e 'alarm 20; exec @ARGV' "$@"; }
x() { echo "$(date +%T) \$ $*"; T "$@" </dev/null; echo "[exit $?]"; }
sw_vers; uname -m; id | cut -c1-200; ls /Applications | tr '\n' ' '
x networksetup -listallnetworkservices
S=$(networksetup -listallnetworkservices | sed 1d | grep -v '^\*' | head -1)
x networksetup -getautoproxyurl "$S"
cat > /tmp/p.py <<'P'
import http.server,socketserver
class H(http.server.BaseHTTPRequestHandler):
  def do_GET(s):
    if s.path.startswith('/proxy.pac'):
      b=b'function FindProxyForURL(u,h){return "PROXY 127.0.0.1:18450; DIRECT";}'
      s.send_response(200);s.send_header('content-type','application/x-ns-proxy-autoconfig');s.send_header('content-length',str(len(b)));s.end_headers();s.wfile.write(b)
    print('GET',s.path[:90],'UA',s.headers.get('user-agent'),flush=True)
  def do_CONNECT(s):
    print('CONNECT',s.path,'UA',s.headers.get('user-agent'),flush=True); s.send_error(502)
  def log_message(*a): pass
socketserver.ThreadingMixIn.daemon_threads=True
class T(socketserver.ThreadingMixIn,http.server.HTTPServer): pass
T(('127.0.0.1',18450),H).serve_forever()
P
python3 /tmp/p.py > /tmp/proxy.log 2>&1 &
sleep 2
x networksetup -setautoproxyurl "$S" http://127.0.0.1:18450/proxy.pac
x networksetup -getautoproxyurl "$S"
x scutil --proxy
x networksetup -setautoproxyurl "$S" ""
x networksetup -getautoproxyurl "$S"
x networksetup -setautoproxystate "$S" off
x networksetup -getautoproxyurl "$S"
x networksetup -setautoproxyurl "$S" http://127.0.0.1:18450/proxy.pac
x security authorizationdb read system.preferences.network
echo == browsers
curl -s -o /dev/null https://example.com -w 'curl %{http_code}\n'
date +%T; T open -a Safari https://example.com/safari; sleep 12
date +%T; T open -a "Google Chrome" --args --no-first-run https://example.org/chrome; sleep 10
date +%T; T swift -e 'import Foundation; let s=DispatchSemaphore(value:0); URLSession.shared.dataTask(with: URL(string:"https://example.net/")!){_,r,e in print("urlsession",r as Any,e as Any); s.signal()}.resume(); s.wait()'
networksetup -setautoproxystate "$S" off
screencapture -x /tmp/a.png; sort /tmp/proxy.log | uniq -c | cut -c1-330 | head -60
echo == cert
openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/k.pem -out /tmp/c.pem -days 100 -subj "/CN=Probe CA" -addext basicConstraints=critical,CA:TRUE 2>/dev/null
x security login-keychain
x security trust-settings-export /tmp/t.plist; head -c 300 /tmp/t.plist
KC=$(security login-keychain | tr -d '" ')
x sudo security authorizationdb read com.apple.trust-settings.user
x sudo security authorizationdb write com.apple.trust-settings.user allow
( sleep 25; screencapture -x /tmp/s.png; pkill -f add-trusted-cert ) &
x security add-trusted-cert -r trustRoot -p ssl -k "$KC" /tmp/c.pem
x security trust-settings-export /tmp/t.plist; head -c 1500 /tmp/t.plist
x security verify-cert -c /tmp/c.pem -L -l -p ssl
SHA=$(openssl x509 -in /tmp/c.pem -noout -fingerprint -sha1 | sed 's/.*=//;s/://g'); echo $SHA
x security remove-trusted-cert /tmp/c.pem
x security delete-certificate -Z $SHA "$KC"
x security trust-settings-export /tmp/t.plist; head -c 1500 /tmp/t.plist
echo == keychain secret
date +%T; printf 'add-generic-password -U -a AdSwatter -s "AdSwatter test" -w "abc123=="\n' | security -i; echo "[exit $?]"
x security find-generic-password -a AdSwatter -s "AdSwatter test" -w
x security delete-generic-password -a AdSwatter -s "AdSwatter test"
echo == system roots; security find-certificate -a /Library/Keychains/System.keychain | grep '"labl"'

kill %1; pkill Safari; pkill 'Google Chrome'; exit 0
