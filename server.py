"""
FastAPI Server for YouTube Comment Username Extractor.
Provides REST and Server-Sent Events (SSE) streaming APIs along with a web dashboard.
"""

import asyncio
import csv
import io
import json
import os
import sys
import threading
import time
import webbrowser
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Deque, Dict, List, Optional

import requests

from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.responses import StreamingResponse, FileResponse, HTMLResponse, Response, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

# Ensure module path is found
current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

from extractor import csv_safe, extract_video_id, get_video_info, stream_comments

app = FastAPI(title="YouTube Comment Username Extractor", version="1.0.0")

# The dashboard is same-origin and does not use cookies, so credentials are
# disabled. (Per the CORS spec, "*" origins cannot be combined with credentials.)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Public deployments can cap the largest extraction and throttle per-IP usage.
# Both are opt-in via environment variables; local usage keeps the defaults.
SERVER_MAX_LIMIT = int(os.environ.get("MAX_LIMIT", "0") or 0)
RATE_LIMIT_PER_MIN = int(os.environ.get("RATE_LIMIT_PER_MIN", "60") or 0)
RATE_LIMIT_WINDOW = 60.0

_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)
_rate_lock = threading.Lock()


def client_ip(request: Request) -> str:
    """Best-effort client IP, honoring the first X-Forwarded-For hop."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    """Simple in-memory sliding-window limiter for the expensive endpoints."""
    path = request.url.path
    if RATE_LIMIT_PER_MIN > 0 and path.startswith(("/api/stream", "/api/download")):
        now = time.monotonic()
        ip = client_ip(request)
        with _rate_lock:
            bucket = _rate_buckets[ip]
            while bucket and now - bucket[0] > RATE_LIMIT_WINDOW:
                bucket.popleft()
            if len(bucket) >= RATE_LIMIT_PER_MIN:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Too many requests. Please wait a minute and try again."},
                )
            bucket.append(now)
            # Occasionally drop stale per-IP buckets so memory stays bounded.
            if len(_rate_buckets) > 5000:
                stale = [
                    key
                    for key, hits in _rate_buckets.items()
                    if not hits or now - hits[-1] > RATE_LIMIT_WINDOW
                ]
                for key in stale:
                    _rate_buckets.pop(key, None)
    return await call_next(request)


def resolve_limit(limit: Optional[int]) -> Optional[int]:
    """Treats <= 0 as unlimited, then applies the optional public cap."""
    if limit is not None and limit <= 0:
        limit = None
    if SERVER_MAX_LIMIT > 0 and (limit is None or limit > SERVER_MAX_LIMIT):
        limit = SERVER_MAX_LIMIT
    return limit

static_dir = os.path.join(current_dir, "static")
os.makedirs(static_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

CSV_HEADERS = [
    "Index",
    "Author",
    "Clean Username",
    "Channel ID",
    "Profile URL",
    "Likes",
    "Type",
    "Date",
    "Comment",
]


def build_csv(users: List[Dict[str, Any]]) -> bytes:
    """Builds an Excel-ready (UTF-8 BOM) CSV with formula-injection safe cells."""
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(CSV_HEADERS)
    for idx, u in enumerate(users, 1):
        writer.writerow([
            idx,
            csv_safe(u.get("author", "")),
            csv_safe(u.get("username", "")),
            csv_safe(u.get("channel_id", "")),
            csv_safe(u.get("profile_url", "")),
            csv_safe(u.get("likes", "0")),
            "Reply" if u.get("is_reply") else "Top Comment",
            csv_safe(u.get("time", "")),
            csv_safe(u.get("text", "")),
        ])
    return output.getvalue().encode("utf-8-sig")


@app.get("/healthz")
def healthz():
    """Lightweight health check used by hosting platforms."""
    return {"status": "ok"}


@app.get("/api/diagnose")
def diagnose(key: str = Query("", description="Optional InnerTube key")):
    """
    TEMPORARY: probe which InnerTube variants work from this host's IP.
    Removed after diagnosing datacenter blocks.
    """
    clients = [
        ("web_keyless", "WEB", "2.20261207.00.00"),
        ("web_embedded_keyless", "WEB_EMBEDDED_PLAYER", "1.20261207.00.00"),
        ("android_keyless", "ANDROID", "19.44.38"),
        ("ios_keyless", "IOS", "19.45.4"),
        ("tv_embedded_keyless", "TVHTML5_SIMPLY_EMBEDDED_PLAYER", "2.0"),
        ("mweb_keyless", "MWEB", "2.20261207.00.00"),
    ]

    def probe(item):
        name, client_name, version = item
        host = "https://m.youtube.com" if name == "mweb_keyless" else "https://www.youtube.com"
        url = f"{host}/youtubei/v1/next"
        if key:
            url += f"?key={key}"
        payload = {
            "context": {
                "client": {
                    "hl": "en",
                    "gl": "US",
                    "clientName": client_name,
                    "clientVersion": version,
                }
            },
            "videoId": "jNQXAC9IVRw",
        }
        try:
            r = requests.post(
                url,
                json=payload,
                headers={"User-Agent": "YTCommentExtractor/1.0", "Content-Type": "application/json"},
                timeout=8,
            )
            text = r.text
            return {
                "variant": name,
                "status": r.status_code,
                "has_comments": "comment-item-section" in text,
                "body_start": text[:160],
            }
        except Exception as exc:  # noqa: BLE001
            return {"variant": name, "error": f"{type(exc).__name__}: {exc}"}

    with ThreadPoolExecutor(max_workers=len(clients)) as pool:
        results = list(pool.map(probe, clients))
    return {"key_supplied": bool(key), "results": results}


@app.get("/")
def serve_index():
    index_file = os.path.join(static_dir, "index.html")
    if os.path.exists(index_file):
        return FileResponse(index_file)
    return HTMLResponse("<h1>Extractor App Initializing...</h1>")


@app.get("/api/info")
def get_info(url: str = Query(..., description="YouTube URL or Video ID")):
    video_id = extract_video_id(url)
    if not video_id:
        raise HTTPException(status_code=400, detail="Invalid YouTube URL or Video ID")
    try:
        info = get_video_info(video_id)
        return info
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/download/csv")
async def download_csv_endpoint(request: Request):
    """Generates a downloadable CSV from posted username records."""
    data = await request.json()
    users = data.get("users", [])
    video_id = data.get("video_id", "extracted")

    csv_bytes = build_csv(users)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="youtube_usernames_{video_id}.csv"',
            "Content-Type": "text/csv; charset=utf-8",
        },
    )


@app.post("/api/download/json")
async def download_json_endpoint(request: Request):
    """Generates a downloadable JSON file from posted username records."""
    data = await request.json()
    users = data.get("users", [])
    video_id = data.get("video_id", "extracted")
    json_bytes = json.dumps(users, indent=2, ensure_ascii=False).encode("utf-8")
    return Response(
        content=json_bytes,
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="youtube_usernames_{video_id}.json"',
            "Content-Type": "application/json; charset=utf-8",
        },
    )


@app.post("/api/download/txt")
async def download_txt_endpoint(request: Request):
    """Generates a downloadable TXT file containing handles/usernames."""
    data = await request.json()
    users = data.get("users", [])
    video_id = data.get("video_id", "extracted")
    clean = data.get("clean", False)
    if clean:
        lines = [u.get("username", "") for u in users]
    else:
        lines = [u.get("author", "") for u in users]
    txt_bytes = "\n".join(lines).encode("utf-8")
    return Response(
        content=txt_bytes,
        media_type="text/plain; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="youtube_usernames_{video_id}.txt"',
            "Content-Type": "text/plain; charset=utf-8",
        },
    )


@app.get("/api/download")
def download_direct_endpoint(
    url: str = Query(..., description="YouTube URL or Video ID"),
    format: str = Query("csv", pattern="^(csv|json|txt)$"),
    limit: Optional[int] = Query(100),
    sort: str = Query("top"),
    unique: bool = Query(True),
    replies: bool = Query(True),
):
    """Direct one-click download endpoint via URL."""
    video_id = extract_video_id(url)
    if not video_id:
        raise HTTPException(status_code=400, detail="Invalid YouTube URL or Video ID")

    sort_by = 0 if sort == "top" else 1
    max_limit = resolve_limit(limit)

    users = list(stream_comments(
        url_or_id=video_id,
        limit=max_limit,
        sort_by=sort_by,
        include_replies=replies,
        unique_users=unique,
    ))

    if format == "json":
        json_bytes = json.dumps(users, indent=2, ensure_ascii=False).encode("utf-8")
        return Response(
            content=json_bytes,
            media_type="application/json; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="youtube_usernames_{video_id}.json"'},
        )
    elif format == "txt":
        txt_bytes = "\n".join([u.get("author", "") for u in users]).encode("utf-8")
        return Response(
            content=txt_bytes,
            media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="youtube_usernames_{video_id}.txt"'},
        )
    else:
        csv_bytes = build_csv(users)
        return Response(
            content=csv_bytes,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="youtube_usernames_{video_id}.csv"'},
        )


@app.get("/api/stream")
async def stream_extracted_users(
    request: Request,
    url: str = Query(...),
    limit: Optional[int] = Query(100),
    sort: str = Query("top"),
    unique: bool = Query(True),
    replies: bool = Query(True),
    api_key: Optional[str] = Query(None),
):
    video_id = extract_video_id(url)
    if not video_id:
        raise HTTPException(status_code=400, detail="Invalid YouTube URL or Video ID")

    sort_by = 0 if sort == "top" else 1
    max_limit = resolve_limit(limit)

    async def event_generator():
        start_time = time.time()
        # 1. Send metadata
        try:
            v_info = get_video_info(video_id)
            yield f"event: metadata\ndata: {json.dumps(v_info)}\n\n"
        except Exception:
            yield f"event: metadata\ndata: {json.dumps({'video_id': video_id, 'title': f'Video {video_id}', 'uploader': 'YouTube'})}\n\n"

        # 2. Stream comments
        extracted_count = 0
        is_done = False
        error_holder: List[str] = []

        # The extractor is synchronous, so run it in a daemon thread and hand
        # results to the event loop through an unbounded queue. An unbounded
        # queue is safe here because the producer stops as soon as `is_done`
        # is set, and it avoids blocking the worker if the client disappears.
        loop = asyncio.get_running_loop()
        queue: "asyncio.Queue[Optional[Dict[str, Any]]]" = asyncio.Queue()

        def deliver(item: Optional[Dict[str, Any]]) -> None:
            """Thread-safe, non-blocking hand-off to the event loop."""
            try:
                loop.call_soon_threadsafe(queue.put_nowait, item)
            except RuntimeError:
                # Event loop already closed; nothing left to deliver to.
                pass

        def worker():
            try:
                def stop_check():
                    return is_done

                for item in stream_comments(
                    url_or_id=video_id,
                    limit=max_limit,
                    sort_by=sort_by,
                    include_replies=replies,
                    unique_users=unique,
                    api_key=api_key,
                    stop_check=stop_check,
                ):
                    if is_done:
                        break
                    deliver(item)
            except Exception as ex:
                error_holder.append(str(ex))
            finally:
                deliver(None)

        thread = threading.Thread(target=worker, daemon=True)
        thread.start()

        try:
            last_progress_time = time.time()

            while True:
                # Check if client disconnected
                if await request.is_disconnected():
                    is_done = True
                    break

                try:
                    item = await asyncio.wait_for(queue.get(), timeout=1.0)
                except asyncio.TimeoutError:
                    if not thread.is_alive() and queue.empty():
                        break
                    # Send heartbeat to keep the connection alive
                    yield f": heartbeat\n\n"
                    continue

                if item is None:
                    # Completed
                    break

                extracted_count += 1
                yield f"event: user\ndata: {json.dumps(item)}\n\n"

                # Send progress update every 0.5s or 10 users
                now = time.time()
                if now - last_progress_time > 0.5 or extracted_count % 10 == 0:
                    last_progress_time = now
                    progress = {
                        "extracted": extracted_count,
                        "elapsed": round(now - start_time, 1),
                        "speed": round(extracted_count / (now - start_time or 0.1), 1),
                    }
                    yield f"event: progress\ndata: {json.dumps(progress)}\n\n"

            if error_holder:
                yield f"event: error\ndata: {json.dumps({'error': error_holder[0]})}\n\n"

            elapsed = round(time.time() - start_time, 2)
            done_payload = {
                "total_extracted": extracted_count,
                "elapsed_seconds": elapsed,
                "rate": round(extracted_count / (elapsed or 0.1), 1),
            }
            yield f"event: done\ndata: {json.dumps(done_payload)}\n\n"

        except Exception as exc:
            yield f"event: error\ndata: {json.dumps({'error': str(exc)})}\n\n"
        finally:
            # Ensure the worker thread winds down even if the generator is
            # closed early (client disconnect / cancellation).
            is_done = True
            thread.join(timeout=2.0)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


def start_server(
    host: Optional[str] = None,
    port: Optional[int] = None,
    open_browser: Optional[bool] = None,
):
    import uvicorn

    # Hosting platforms such as Render/Railway/Fly inject PORT and expect the
    # app to bind 0.0.0.0 without trying to open a local browser.
    is_deployed = bool(os.environ.get("PORT"))
    host = host or os.environ.get("HOST", "0.0.0.0" if is_deployed else "127.0.0.1")
    port = port or int(os.environ.get("PORT", "8000"))
    if open_browser is None:
        open_browser = os.environ.get(
            "OPEN_BROWSER", "0" if is_deployed else "1"
        ) == "1"

    display_host = "127.0.0.1" if host in ("0.0.0.0", "::") else host
    url = f"http://{display_host}:{port}"
    print(f"===========================================================")
    print(f"  YouTube Comment Extractor Web App")
    print(f"  Running at: {url}")
    print(f"===========================================================")
    if open_browser:
        def _open():
            time.sleep(1.2)
            try:
                webbrowser.open(url)
            except Exception:
                pass
        import threading
        threading.Thread(target=_open, daemon=True).start()

    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    start_server()
