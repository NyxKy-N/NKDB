"""Windows-only, disposable TURN control for the Companion emulator fixture.

Docker Desktop does not publish ports on some internal bridges. Keep that
isolation and let the two test clients access only their own coturn listener.
Run standalone to test both relay allocations before booting an AVD.
"""
from contextlib import contextmanager, ExitStack
from ipaddress import IPv4Address
import json
import os
from pathlib import Path
import secrets
import socket
from socketserver import BaseRequestHandler, ThreadingTCPServer
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock, Thread
import uuid


IMAGE = "coturn/coturn:alpine"
HOST = "npipe:////./pipe/dockerDesktopLinuxEngine"
LOOPBACK = "127.0.0.1"


def _docker(*args):
    env = dict(os.environ, DOCKER_HOST=HOST)
    env.pop("DOCKER_CONTEXT", None)
    return subprocess.Popen(["docker", "--host", HOST, *args], env=env,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)


def _read(*args):
    with _docker(*args) as proc:
        try:
            output, _ = proc.communicate(timeout=45)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
            raise RuntimeError("Local TURN Docker operation timed out") from None
        if proc.returncode:
            raise RuntimeError("Local TURN Docker operation failed: " + args[0])
    return output.decode("utf-8").strip()


class _Client(BaseRequestHandler):
    def handle(self):
        client, server = self.request, self.server
        with server.lock:
            if server.stopping or len(server.active) >= 12:
                return
            proc = _docker("exec", "-i", server.container, "/bin/busybox", "nc", server.ip, "3478")
            server.active[client] = proc

        def replies():
            try:
                while data := proc.stdout.read1(65536):
                    client.sendall(data)
            except OSError:
                pass
            finally:
                _disconnect(client)

        thread = Thread(target=replies)
        thread.start()
        try:
            while data := client.recv(65536):
                proc.stdin.write(data)
                proc.stdin.flush()
        except OSError:
            pass
        finally:
            _disconnect(client)
            proc.kill()
            proc.wait()
            thread.join()
            proc.stdout.close()
            try:
                proc.stdin.close()
            except OSError:
                pass
            with server.lock:
                server.active.pop(client, None)


def _disconnect(client):
    try:
        client.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


class _Loopback(ThreadingTCPServer):
    def handle_error(self, request, client_address):
        # Never log client endpoints, TURN credentials or wire bytes.
        print("Fixture TURN connection failed", flush=True)


@contextmanager
def _listen(container, network):
    info = json.loads(_read("inspect", container))[0]
    endpoints = info["NetworkSettings"]["Networks"]
    if (set(endpoints) != {network} or info["HostConfig"]["PortBindings"]
            or not info["State"]["Running"] or info["Config"]["Image"] != IMAGE):
        raise RuntimeError("Unexpected local relay configuration")
    address = IPv4Address(endpoints[network]["IPAddress"])
    if not address.is_private or address.is_loopback:
        raise RuntimeError("Expected private fixture network")
    with _Loopback((LOOPBACK, 0), _Client) as server:
        server.lock, server.active, server.stopping = Lock(), {}, False
        server.container, server.ip = container, str(address)
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            yield server.server_address[1]
        finally:
            with server.lock:
                server.stopping = True
                for client, proc in server.active.items():
                    _disconnect(client)
                    proc.kill()
            server.shutdown()
            thread.join()


@contextmanager
def local_turn():
    if os.name != "nt" or any(os.getenv(key) != "1" for key in ("NKDB_TEST_RELAY", "NKDB_TEST_RELAY_STDIO")):
        raise RuntimeError("Enable both local TURN fixture flags on Windows")
    network = "nkdb-fixture-" + uuid.uuid4().hex
    with TemporaryDirectory(prefix="nkdb-turn-") as tmp, ExitStack() as stack:
        _read("network", "create", "--internal", "--driver", "bridge", network)
        stack.callback(_read, "network", "rm", network)
        containers, settings = {}, {}
        for role in ("browser", "webview"):
            path = Path(tmp) / (role + ".conf")
            key = secrets.token_hex(24)
            path.write_text("lt-cred-mech\nrealm=nkdb.invalid\nuser=fixture:" + key +
                            "\nno-tls\nno-dtls\nno-multicast-peers\nno-udp\nno-cli\n", encoding="ascii")
            container = _read("create", "--name", network+"-"+role, "--pull=never", "--network", network,
                              "--log-driver", "none", "--mount",
                              f"type=bind,source={path},target=/tmp/nkdb-test.conf,readonly",
                              IMAGE, "-c", "/tmp/nkdb-test.conf")
            stack.callback(_read, "rm", "-fv", container)
            _read("start", container)
            containers[role] = container
            settings[role] = {"credential": key}
        info = json.loads(_read("network", "inspect", network))[0]
        if not info["Internal"] or info["Driver"] != "bridge" or set(info["Containers"]) != set(containers.values()):
            raise RuntimeError("Expected two isolated TURN fixtures")
        for role, container in containers.items():
            settings[role]["port"] = stack.enter_context(_listen(container, network))
        target = Path(tmp) / "turn.json"
        target.write_text(json.dumps(settings), encoding="ascii")
        yield target


def preflight():
    from playwright.sync_api import sync_playwright
    with local_turn() as settings, sync_playwright() as pw, pw.chromium.launch(
            channel="chrome", args=["--disable-background-networking", "--disable-component-update"]) as browser:
        page = browser.new_page(service_workers="block")
        page.route("**/*", lambda route: route.abort())
        # No navigation. Use real relay-only peers, verify their nominated
        # routes and await an echo from the opposite endpoint.
        ok = page.evaluate("""async config => {
          const [a,b]=Object.values(config).map(({port,credential})=>new RTCPeerConnection({
            iceTransportPolicy:'relay',
            iceServers:[{urls:'turn:127.0.0.1:'+port+'?transport=tcp',username:'fixture',credential}]
          }))
          async function send(from,to,description){
            await from.setLocalDescription(description)
            if(from.iceGatheringState!=='complete')await new Promise(resolve=>{
              from.onicegatheringstatechange=()=>{if(from.iceGatheringState==='complete')resolve()}
            })
            await to.setRemoteDescription(from.localDescription)
          }
          async function relay(peer){
            const stats=await peer.getStats()
            return [...stats.values()].some(s=>s.type==='candidate-pair'&&s.nominated&&s.state==='succeeded'
              &&stats.get(s.localCandidateId)?.candidateType==='relay')
          }
          async function exchange(){
            const channel=a.createDataChannel('fixture')
            const ack=new Promise(resolve=>{
              b.ondatachannel=({channel:c})=>{c.onmessage=e=>c.send(e.data)}
              channel.onopen=()=>channel.send('local')
              channel.onmessage=e=>resolve(e.data==='local')
            })
            await send(a,b,await a.createOffer())
            await send(b,a,await b.createAnswer())
            return await ack&&await relay(a)&&await relay(b)
          }
          try{return await Promise.race([exchange(),new Promise(resolve=>setTimeout(()=>resolve(false),25000))])}
          catch{return false}
          finally{a.close();b.close()}
        }""", json.loads(settings.read_text(encoding="ascii")))
        if not ok:
            raise RuntimeError("Local two-relay RTC preflight failed")
    print("PASS isolated TURN, two relay allocations, channel echo and cleanup")


if __name__ == "__main__":
    preflight()
