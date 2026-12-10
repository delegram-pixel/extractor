"""
FastAPI Server for YouTube Comment Username Extractor.
Provides REST and Server-Sent Events (SSE) streaming APIs along with a web dashboard.
"""

import asyncio
import json
import os
import sys
import time
import webbrowser
from typing import Optional

from fastapi import FastAPI, Query, HTTPException, Request
from fastapi.responses import StreamingResponse, FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware

# Ensure module path is found
current_dir = os.path.dirname(os.path.abspath(__file__))
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

from extractor import extract_video_id, get_video_info, stream_comments

app = FastAPI(title="YouTube Comment Username Extractor", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

static_dir = os.path.join(current_dir, "static")
os.makedirs(static_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")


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
    import io, csv
    from fastapi.responses import Response
    data = await request.json()
    users = data.get("users", [])
    video_id = data.get("video_id", "extracted")

    output = io.StringIO()
    output.write("\ufeff")  # UTF-8 BOM for Excel
    writer = csv.writer(output)
    writer.writerow(["Index", "Author", "Clean Username", "Channel ID", "Profile URL", "Likes", "Type", "Date", "Comment"])
    for idx, u in enumerate(users, 1):
        writer.writerow([
            idx,
            u.get("author", ""),
            u.get("username", ""),
            u.get("channel_id", ""),
            u.get("profile_url", ""),
            u.get("likes", "0"),
            "Reply" if u.get("is_reply") else "Top Comment",
            u.get("time", ""),
            u.get("text", ""),
        ])

    csv_bytes = output.getvalue().encode("utf-8-sig")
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
    from fastapi.responses import Response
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
    from fastapi.responses import Response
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
    import io, csv
    from fastapi.responses import Response

    video_id = extract_video_id(url)
    if not video_id:
        raise HTTPException(status_code=400, detail="Invalid YouTube URL or Video ID")

    sort_by = 0 if sort == "top" else 1
    max_limit = None if (limit is None or limit <= 0) else limit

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
        output = io.StringIO()
        output.write("\ufeff")
        writer = csv.writer(output)
        writer.writerow(["Index", "Author", "Clean Username", "Channel ID", "Profile URL", "Likes", "Type", "Date", "Comment"])
        for idx, u in enumerate(users, 1):
            writer.writerow([
                idx,
                u.get("author", ""),
                u.get("username", ""),
                u.get("channel_id", ""),
                u.get("profile_url", ""),
                u.get("likes", "0"),
                "Reply" if u.get("is_reply") else "Top Comment",
                u.get("time", ""),
                u.get("text", ""),
            ])
        csv_bytes = output.getvalue().encode("utf-8-sig")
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
    max_limit = None if (limit is None or limit <= 0) else limit

    async def event_generator():
        start_time = time.time()
        # 1. Send metadata
        try:
            v_info = get_video_info(video_id)
            yield f"event: metadata\ndata: {json.dumps(v_info)}\n\n"
        except Exception:
            yield f"event: metadata\ndata: {json.dumps({'video_id': video_id, 'title': f'Video {video_id}', 'uploader': 'YouTube'})}\n\n"

        # 2. Stream comments
        scanned_count = 0
        extracted_count = 0

        # We run the synchronous comment generator in a background thread or iterate with asyncio.sleep(0)
        try:
            loop = asyncio.get_event_loop()
            queue = asyncio.Queue(maxsize=100)
            is_done = False
            error_holder = []

            def worker():
                nonlocal is_done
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
                        asyncio.run_coroutine_threadsafe(queue.put(item), loop).result()
                except Exception as ex:
                    error_holder.append(str(ex))
                finally:
                    asyncio.run_coroutine_threadsafe(queue.put(None), loop).result()

            # Start worker thread
            import threading
            thread = threading.Thread(target=worker, daemon=True)
            thread.start()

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
                    # Send heartbeat / progress
                    yield f": heartbeat\n\n"
                    continue

                if item is None:
                    # Completed
                    break

                extracted_count += 1
                scanned_count += 1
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

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


def start_server(host: str = "127.0.0.1", port: int = 8000, open_browser: bool = True):
    import uvicorn
    url = f"http://{host}:{port}"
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
