import http.server
import json
import os
import posixpath
import subprocess
import sys
import urllib.parse

PORT = int(os.environ.get("PORT", 8080))
BIND_ADDRESS = os.environ.get("BIND_ADDRESS", "127.0.0.1")
PUBLIC_DIR = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "public"))

class SecureBFFRequestHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)
        if parsed_url.path in ("/api/token", "/api/token/"):
            self.handle_token_request()
        elif parsed_url.path in ("/api/user-credit-info", "/api/user-credit-info/"):
            self.handle_user_info_request()
        else:
            super().do_GET()

    def do_POST(self):
        parsed_url = urllib.parse.urlparse(self.path)
        if parsed_url.path in ("/api/log", "/api/log/"):
            self.handle_log_request()
        else:
            self.send_response(404)
            self.end_headers()

    def handle_log_request(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            post_data = self.rfile.read(content_length)
            log_data = json.loads(post_data.decode('utf-8'))
            print(f"[CLIENT_LOG] {log_data.get('level', 'INFO')}: {log_data.get('message')}", file=sys.stderr)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"status": "success"}).encode("utf-8"))
        except Exception as e:
            print(f"Error handling client log: {e}", file=sys.stderr)
            self.send_response(500)
            self.end_headers()

    def get_gcp_token(self):
        token = None
        last_err = None

        # 1. Attempt to retrieve token from Google Cloud Metadata Server (for Cloud Run environment)
        try:
            import urllib.request
            metadata_url = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token"
            req = urllib.request.Request(metadata_url)
            req.add_header("Metadata-Flavor", "Google")
            # Set a small 2-second timeout so local development falls back quickly
            with urllib.request.urlopen(req, timeout=2) as response:
                metadata_res = json.loads(response.read().decode("utf-8"))
                token = metadata_res.get("access_token")
                if token:
                    print("Successfully retrieved access token from GCP Metadata Server.", file=sys.stderr)
                    return token
        except Exception as e:
            last_err = e

        # 2. Local fallback: search through standard developer gcloud paths (for local developer workstation)
        if not token:
            gcloud_paths = [
                "/usr/local/google/home/sgardezi/google-cloud-sdk/bin/gcloud",
                os.path.expanduser("~/google-cloud-sdk/bin/gcloud"),
                "gcloud"
            ]
            for path in gcloud_paths:
                try:
                    # Command is fully hardcoded to prevent Command Injection
                    token_bytes = subprocess.check_output(
                        [path, "auth", "application-default", "print-access-token"],
                        stderr=subprocess.PIPE,
                        timeout=10
                    )
                    token = token_bytes.decode("utf-8").strip()
                    if token:
                        print("Successfully retrieved access token via local gcloud CLI.", file=sys.stderr)
                        return token
                except Exception as e:
                    last_err = e
                    continue

        raise Exception(f"Failed to obtain token. Last error: {last_err}")

    def handle_token_request(self):
        try:
            token = self.get_gcp_token()
            response_data = json.dumps({"token": token}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(response_data)))
            self.end_headers()
            self.wfile.write(response_data)
        except Exception as e:
            err_msg = f"Error retrieving gcloud access token: {str(e)}"
            print(err_msg, file=sys.stderr)
            response_data = json.dumps({"error": "Failed to generate access token"}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(response_data)))
            self.end_headers()
            self.wfile.write(response_data)

    def handle_user_info_request(self):
        try:
            token = self.get_gcp_token()
            
            # Query Google Cloud Datastore for test_user
            project_id = "genaillentsearch"
            url = f"https://datastore.googleapis.com/v1/projects/{project_id}:lookup"
            
            lookup_payload = {
                "databaseId": "cymbalcredit",
                "keys": [
                    {
                        "partitionId": {
                            "projectId": project_id,
                            "databaseId": "cymbalcredit"
                        },
                        "path": [
                            {
                                "kind": "UserCreditInfo",
                                "name": "test_user"
                            }
                        ]
                    }
                ]
            }
            
            req = urllib.request.Request(
                url,
                data=json.dumps(lookup_payload).encode("utf-8"),
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                    "x-goog-request-params": f"project_id={project_id}&database_id=cymbalcredit"
                },
                method="POST"
            )
            
            with urllib.request.urlopen(req, timeout=10) as response:
                res_data = json.loads(response.read().decode("utf-8"))
                
            found_entities = res_data.get("found", [])
            if not found_entities:
                self.send_response(404)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "User credit info not found"}).encode("utf-8"))
                return
                
            # Extract and decode properties
            entity = found_entities[0].get("entity", {})
            properties = entity.get("properties", {})
            
            decoded_info = {}
            for key, val in properties.items():
                if "stringValue" in val:
                    decoded_info[key] = val["stringValue"]
                elif "integerValue" in val:
                    decoded_info[key] = int(val["integerValue"])
                elif "doubleValue" in val:
                    decoded_info[key] = float(val["doubleValue"])
                elif "booleanValue" in val:
                    decoded_info[key] = bool(val["booleanValue"])
                elif "arrayValue" in val:
                    items = val["arrayValue"].get("values", [])
                    decoded_items = []
                    for item in items:
                        if "stringValue" in item:
                            decoded_items.append(item["stringValue"])
                        elif "integerValue" in item:
                            decoded_items.append(int(item["integerValue"]))
                    decoded_info[key] = decoded_items
                    
            response_data = json.dumps(decoded_info).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(response_data)))
            self.end_headers()
            self.wfile.write(response_data)
            
        except Exception as e:
            err_msg = f"Error retrieving user credit info from Datastore: {str(e)}"
            print(err_msg, file=sys.stderr)
            response_data = json.dumps({"error": str(e)}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(response_data)))
            self.end_headers()
            self.wfile.write(response_data)


    def translate_path(self, path):
        # Enforce directory root strictly and prevent null-byte/path traversal attacks
        parsed_url = urllib.parse.urlparse(path)
        clean_path = parsed_url.path
        
        if "\x00" in clean_path:
            return ""
            
        normalized = posixpath.normpath(urllib.parse.unquote(clean_path))
        segments = normalized.split("/")
        segments = [s for s in segments if s]
        
        target_path = PUBLIC_DIR
        for segment in segments:
            if segment in (os.curdir, os.pardir) or os.path.dirname(segment):
                continue
            target_path = os.path.join(target_path, segment)
            
        real_target = os.path.realpath(target_path)
        if not real_target.startswith(PUBLIC_DIR + os.path.sep) and real_target != PUBLIC_DIR:
            return ""
            
        return real_target

    def end_headers(self):
        # Apply high-security response headers for session shielding
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; "
            "connect-src 'self' wss://us-central1-aiplatform.googleapis.com; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; "
            "media-src 'self' blob:; "
            "img-src 'self' data: blob:;"
        )
        super().end_headers()

def run():
    # Ensure public directory exists
    if not os.path.exists(PUBLIC_DIR):
        os.makedirs(PUBLIC_DIR)

    server_address = (BIND_ADDRESS, PORT)
    # Enable multithreaded HTTP serving to prevent deadlocks during real-time streams
    import socketserver
    class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
        pass

    httpd = ThreadingHTTPServer(server_address, SecureBFFRequestHandler)
    print(f"BFF Server listening on http://{BIND_ADDRESS}:{PORT} ...")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nServer shutting down.")
        httpd.server_close()

if __name__ == "__main__":
    run()
