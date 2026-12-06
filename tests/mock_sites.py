"""Stand-ins for chatgpt.com and gemini.google.com, for testing the extension:
pages shaped like theirs (message box, chat turns, Gemini's Usage page) and the answers it reads."""
import json, ssl, sys, time, datetime
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

NOW = time.time()
GPT_CHAT = "6650a1b2-0000-4000-8000-1234567890ab"
GEM_CHAT = "a1b2c3d4e5f60789"
LONG = "Here is a detailed answer about planning a product launch, step by step. " * 300

def gpt_usage():
    return {"plan_type": "plus", "rate_limit": {
        "allowed": True, "limit_reached": False,
        "primary_window": {"used_percent": 23, "limit_window_seconds": 18000, "reset_after_seconds": 7380, "reset_at": int(NOW + 7380)},
        "secondary_window": {"used_percent": 41, "limit_window_seconds": 604800, "reset_after_seconds": 300000, "reset_at": int(NOW + 300000)}},
        "additional_rate_limits": None,
        "credits": {"has_credits": True, "unlimited": False, "balance": "120"}}

def gpt_conversation():
    mapping, parent = {}, None
    for i in range(6):
        nid = f"n{i}"
        role = "user" if i % 2 == 0 else "assistant"
        mapping[nid] = {"id": nid, "parent": parent, "children": [], "message": {
            "author": {"role": role}, "content": {"content_type": "text", "parts": ["How should I plan the launch?" if role == "user" else LONG]},
            "metadata": {"model_slug": "gpt-5-1"} if role == "assistant" else {}}}
        parent = nid
    return {"title": "Launch plan", "current_node": parent, "mapping": mapping}

GPT_PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>ChatGPT</title>
<style>body{font-family:system-ui;margin:0;display:flex;height:100vh}nav{width:240px;background:#f9f9f9;padding:12px}
main{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;padding:24px}
.thread{width:720px;flex:1;overflow:auto}.wrap{width:720px}form{border:1px solid #ddd;border-radius:24px;padding:14px 18px}
#prompt-textarea{min-height:24px;outline:none}</style></head>
<body><nav><b>ChatGPT</b><p>Recents</p></nav><main><div class="thread"><p>How should I plan the launch?</p><p>Here is a detailed answer…</p></div>
<div class="wrap"><form><div id="prompt-textarea" contenteditable="true">Ask anything</div></form></div></main></body></html>"""

def gem_usage_json():
    iso = lambda t: datetime.datetime.utcfromtimestamp(t).strftime("%Y-%m-%dT%H:%M:%S.000000Z")
    pools = [{"poolType": "GXU_WEEKLY", "percentageUsed": 30, "remainingCredits": "8000", "gxu": {"windowRefreshesAt": iso(NOW + 4 * 86400)}},
             {"poolType": "GXU_FIVE_HOURLY", "percentageUsed": 12, "remainingCredits": "500", "gxu": {"windowRefreshesAt": iso(NOW + 3 * 3600)}}]
    return ")]}'\n" + json.dumps([{"data": {"viewer": {"if_can_see_usage_limits": {"rpcs": {"getUsageInfo": {"subscriptionTier": "TIER1", "pools": pools}}}}}}])

QUERY = "/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery"
def usage_script():
    # Like the real page: the data sits JSON-escaped inside a script string.
    inner = gem_usage_json().split("\n", 1)[1]
    return "<script>window.WIZ_data = " + json.dumps(inner) + ";</script>"

def gem_usage_page():
    wk = datetime.datetime.fromtimestamp(NOW + 4 * 86400)
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Usage</title></head><body><main>
<h1>Usage limits</h1><p>Updated just now</p>
<div class="card"><div><span>Current usage</span><span>info</span></div><div><span>12% used</span></div><div><span>Resets at 3:44 PM</span></div></div>
<div class="card"><div><span>Weekly limit</span></div><div><span>Resets {wk.strftime('%b')} {wk.day} at 3:44 PM</span></div><div><span>30% used</span></div></div>
</main>""" + usage_script() + """</body></html>"""

GEM_PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>Gemini</title>
<style>body{font-family:system-ui;margin:0;display:flex;height:100vh}nav{width:240px;background:#f0f4f9;padding:12px}
main{flex:1;display:flex;flex-direction:column;align-items:center;padding:24px}.conv{width:720px;flex:1;overflow:auto}
input-area-v2{display:block;width:720px;border-radius:28px;background:#f0f4f9;padding:14px 20px}</style></head>
<body><nav><b>Gemini</b></nav><main><div class="conv">
<user-query>How should I plan the launch?</user-query><model-response>""" + LONG[:6000] + """</model-response>
<user-query>And the budget?</user-query><model-response>""" + LONG[:4000] + """</model-response></div>
<input-area-v2><rich-textarea><div class="ql-editor" contenteditable="true" role="textbox">Ask Gemini</div></rich-textarea></input-area-v2>
</main></body></html>"""

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, body, ctype="application/json", code=200):
        b = body.encode() if isinstance(body, str) else body
        self.send_response(code); self.send_header("content-type", ctype); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        host = (self.headers.get("host") or "").split(":")[0]
        p = self.path.split("?")[0]
        if host == "chatgpt.com":
            if p == "/api/auth/session": return self.send(json.dumps({"accessToken": "test-token", "user": {"name": "Test"}}))
            if p.startswith("/backend-api/"):
                if self.headers.get("authorization") != "Bearer test-token": return self.send("{}", code=401)
                if p == "/backend-api/wham/usage": return self.send(json.dumps(gpt_usage()))
                if p == f"/backend-api/conversation/{GPT_CHAT}": return self.send(json.dumps(gpt_conversation()))
                return self.send("{}", code=404)
            return self.send(GPT_PAGE, "text/html")
        if host == "gemini.google.com":
            if p == QUERY:
                return self.send(gem_usage_json() if "includeUsageLimits" in self.path or "includeUsageLimits" in __import__("urllib.parse").parse.unquote(self.path) else ")]}'\n[]")
            if p.startswith("/usage"): return self.send(gem_usage_page(), "text/html")
            return self.send(GEM_PAGE, "text/html")
        self.send("not found", "text/plain", 404)

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8444
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain("cert.pem", "key.pem")
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    print(f"mock chatgpt.com / gemini.google.com on https://127.0.0.1:{port}")
    srv.serve_forever()
