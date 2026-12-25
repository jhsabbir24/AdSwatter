import http.server,socketserver,subprocess,ctypes,time,struct
L=ctypes.CDLL(None)
def path(pid):
  b=ctypes.create_string_buffer(4096); L.proc_pidpath(pid,b,4096); return b.value.decode()
def resp(pid):
  try: return L.responsibility_get_pid_responsible_for_pid(pid)
  except Exception as e: return str(e)
def who(port):
  t=time.time(); o=subprocess.run(['netstat','-anv','-p','tcp'],capture_output=True,text=True).stdout.splitlines(); t1=time.time()
  rows=[l for l in o if ('127.0.0.1.%d '%port) in l]
  l=subprocess.run(['lsof','-nP','-a','-iTCP@127.0.0.1:%d'%port,'-Fpcn'],capture_output=True,text=True).stdout.replace('\n',' '); t2=time.time()
  return ('netstat %.0fms %s || lsof %.0fms %s'%((t1-t)*1e3,rows,(t2-t1)*1e3,l), l)
class H(http.server.BaseHTTPRequestHandler):
  def do_GET(s):
    b=b'function FindProxyForURL(u,h){return "PROXY 127.0.0.1:18450; DIRECT";}'
    s.send_response(200);s.send_header('content-type','application/x-ns-proxy-autoconfig');s.send_header('content-length',str(len(b)));s.end_headers();s.wfile.write(b)
  def do_CONNECT(s):
    w,l=who(s.client_address[1]); r=[]
    for p in {int(x[1:]) for x in l.split() if x[0]=='p' and x[1:].isdigit()}: r.append((p,path(p),resp(p),path(resp(p)) if isinstance(resp(p),int) else ''))
    print('CONNECT',s.path,'HEADERS',dict(s.headers),w,r,flush=True); s.send_error(502)
  def log_message(*a): pass
class T(socketserver.ThreadingMixIn,http.server.HTTPServer): daemon_threads=True
T(('127.0.0.1',18450),H).serve_forever()
