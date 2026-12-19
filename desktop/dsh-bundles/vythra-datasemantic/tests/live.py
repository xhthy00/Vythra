"""Optional smoke test. Requires the DataSemantic venv, a local postgres:17-alpine image and Node."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[3]
repo = Path(sys.argv[1]).resolve()
registry = repo / "models" / "registry.json"
bundle = json.loads(registry.read_text(encoding="utf8"))["bundles"][0]
assert bundle["bundle_id"] == "education-demo-v1"


def docker(*args, **kwargs):
    return subprocess.check_output(["docker", *args], text=True, **kwargs).strip()


def studio_smoke(pg, temp, env):
    # Only the disposable network, test sources and synthetic models are shared.
    network = "vythra-test-" + secrets.token_hex(6)
    docker("network", "create", network)
    service = None
    try:
        docker("network", "connect", "--alias", "pg", network, pg)
        sources = temp / "sources.json"
        settings = json.loads(sources.read_text())
        settings["sources"][0].update(host="pg", port=5432)
        sources.write_text(json.dumps(settings))
        image = os.environ.get("VYTHRA_STUDIO_TEST_IMAGE")
        env.update(WREN_REGISTRY_PATH="/fixtures/registry.json", WREN_STUDIO_ENABLED="true",
                   WREN_STUDIO_PASSWORD=secrets.token_hex(24), WREN_STUDIO_DATA_DIR="/tmp/studio",
                   WREN_EXECUTION_SOURCES_PATH="/fixtures/sources.json")
        if image:
            env.pop("PYTHONPATH", None)
        else:
            env["PYTHONPATH"] = "/updated"
        args = [arg for key in env if key.startswith("WREN_") or key in ("TEST_DB_PASSWORD", "PYTHONPATH")
                for arg in ("-e", key)]
        if not image:
            args.extend(["-v", f"{repo / 'src'}:/updated:ro"])
        service = docker("run", "--rm", "--pull=never", "-d", "--network", network,
                         "-p", "127.0.0.1::8090", "-v", f"{temp}:/fixtures:ro",
                         *args, image or "datasemantic:0.1.0", env=env)
        port = int(docker("port", service, "8090/tcp").split(":")[-1])
        url = f"http://127.0.0.1:{port}"
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(150):
            try:
                with opener.open(url + "/health/ready", timeout=1):
                    break
            except OSError:
                time.sleep(.4)
        else:
            raise RuntimeError("Studio did not become ready")
        subprocess.run(["node", "--test", "dsh-bundles/vythra-datasemantic/tests/bundle.test.mjs"],
                       env={**os.environ, "STUDIO_TEST_URL": url, "STUDIO_TEST_KEY": env["WREN_SERVICE_TOKEN"],
                            "STUDIO_TEST_PASSWORD": env["WREN_STUDIO_PASSWORD"]},
                       cwd=ROOT, check=True, timeout=180)
    finally:
        if service:
            docker("stop", "-t", "3", service)
        docker("network", "disconnect", network, pg)
        docker("network", "rm", network)


def run(pg, temp, password):
    for _ in range(60):
        try:
            docker("exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "postgres")
            break
        except subprocess.CalledProcessError:
            time.sleep(0.5)
    port = int(docker("port", pg, "5432/tcp").split(":")[-1])
    docker("exec", "-i", pg, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", input=f"""
        CREATE ROLE reader LOGIN PASSWORD '{password}';
        CREATE SCHEMA edu_analysis;
        CREATE TABLE edu_analysis.v_student_subject_score(exam_batch_id varchar, score float8, score_status varchar, school_id varchar);
        INSERT INTO edu_analysis.v_student_subject_score VALUES
          ('exam_demo',0,'valid','a'),('exam_demo',80,'valid','b'),('exam_demo',100,'absent','a'),('other',100,'valid','b');
        GRANT USAGE ON SCHEMA edu_analysis TO reader;
        GRANT SELECT ON edu_analysis.v_student_subject_score TO reader;
    """)
    source = temp / "sources.json"
    source.write_text(json.dumps({"sources": [dict(source_id="test", dialect="postgres", host="127.0.0.1",
        port=port, database="postgres", user="reader", password_env="TEST_DB_PASSWORD", tls="disable")]}))
    token = secrets.token_hex(32)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        http_port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{http_port}"
    config = temp / "client.json"
    config.write_text(json.dumps(dict(url=url, token=token, bundle_id=bundle["bundle_id"],
        manifest_hash=bundle["manifest_hash"], source_id="test", model="student_subject_score",
        dimension="exam_batch_id", value="valid_score")))
    # Both publications live only in this test directory. Keep the shipped manifest byte-identical.
    original = (registry.parent / bundle["manifest_path"]).read_bytes()
    (temp / "demo.json").write_bytes(original)
    mdl = json.loads(original)
    model = mdl["models"][0]
    model["properties"]["semanticModel"] = dict(
        schema_version=2, object=model["name"], columns=[c["name"] for c in model["columns"]],
        grain=["record"], dimensions=[dict(id="record", label="Record", fields=["score_id"]),
                                     dict(id="exam", label="Exam", fields=["exam_batch_id"]),
                                     dict(id="school", label="School", fields=["school_id"])],
        capabilities=[dict(id="ranking", measures=["valid.avg"], operations=["rank"], population="recorded")],
        measures=[dict(id="valid.avg", label="Mean", field="valid_score", operation="avg",
                       description="Mean of valid scores", population="recorded", required_dimensions=["exam"]),
                  dict(id="valid.count", label="Count", field="valid_score", operation="count",
                       description="Valid records", population="recorded", required_dimensions=["exam"])])
    v2 = json.dumps(mdl).encode()
    (temp / "v2.json").write_bytes(v2)
    version = dict(bundle_id="test-v2", manifest_hash=hashlib.sha256(v2).hexdigest())
    local_registry = temp / "registry.json"
    local_registry.write_text(json.dumps({"bundles": [
        dict(bundle, manifest_path="demo.json"), dict(version, manifest_path="v2.json", dialect="postgres")]}))
    plan_only = json.loads(config.read_text())
    plan_only.pop("source_id")
    (temp / "plan.json").write_text(json.dumps({**plan_only, **version}))
    plan_only.pop("dimension")
    plan_only.pop("value")
    (temp / "v2-client.json").write_text(json.dumps({**plan_only, **version, "source_id": "test", "policy": "pilot"}))
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("WREN_")}
    env.update(WREN_REGISTRY_PATH=str(local_registry), WREN_SERVICE_TOKEN=token,
               WREN_EXECUTION_SOURCES_PATH=str(source), TEST_DB_PASSWORD=password,
               PYTHONDONTWRITEBYTECODE="1", PYTHONUTF8="1", PYTHONPATH=str(repo / "src"))
    if "--studio" in sys.argv:
        return studio_smoke(pg, temp, env)
    server = subprocess.Popen([sys.executable, "-B", "-m", "uvicorn", "wren_semantic.app:create_app",
        "--factory", "--host", "127.0.0.1", "--port", str(http_port), "--no-access-log"], cwd=temp, env=env)
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("DataSemantic failed to start")
            try:
                with opener.open(url + "/health/ready", timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(0.25)
        else:
            raise TimeoutError("DataSemantic not ready")
        subprocess.run(["node", "--test", "dsh-bundles/vythra-datasemantic/tests/bundle.test.mjs"],
            env={**os.environ, "VYTHRA_TEST_SEMANTIC_CONFIG": str(config)}, cwd=ROOT, check=True, timeout=150)
    finally:
        server.terminate()
        server.wait(timeout=10)


with TemporaryDirectory(prefix="vythra-semantic-") as scratch:
    pg = docker("run", "--rm", "--pull=never", "-d", "--tmpfs", "/var/lib/postgresql/data",
                "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD",
                "postgres:17-alpine", env={**os.environ, "POSTGRES_PASSWORD": secrets.token_hex(32)})
    try:
        run(pg, Path(scratch), secrets.token_hex(24))
    finally:
        docker("stop", "-t", "2", pg)
