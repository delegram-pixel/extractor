"""
Core YouTube Comment & Username Extractor.

Extracts usernames, handles, channel IDs, and comment details from any YouTube
video URL. Uses YouTube's public InnerTube web endpoint (the same endpoint the
YouTube website itself calls) with optional fallback to the official YouTube
Data API v3.
"""

import json
import logging
import re
import threading
import time
import urllib.parse
from typing import Dict, Any, Generator, Optional, Set
import requests

logger = logging.getLogger(__name__)

# Identify this client honestly. YouTube's public endpoint works without
# browser or Origin header spoofing.
APP_USER_AGENT = "YTCommentExtractor/1.0 (+https://github.com/delegram-pixel/extractor)"

HEADERS = {
    "User-Agent": APP_USER_AGENT,
    "Content-Type": "application/json",
}

INNERTUBE_BASE_URL = "https://www.youtube.com/youtubei/v1/next"
INNERTUBE_CONFIG_TTL = 6 * 60 * 60  # seconds

_config_lock = threading.Lock()
_config_cache: Dict[str, Any] = {
    "key": None,
    "client_version": None,
    "fetched_at": 0.0,
}


def _discover_innertube_config(video_id: str) -> Dict[str, str]:
    """
    Reads YouTube's current public InnerTube client settings from a normal
    watch page. YouTube embeds these values in every page, so no API key or
    secret is stored in this repository, and the values stay current when
    YouTube rotates them.
    """
    now = time.time()
    with _config_lock:
        cached_key = _config_cache.get("key")
        cached_version = _config_cache.get("client_version")
        fetched_at = _config_cache.get("fetched_at") or 0.0
        if cached_key and cached_version and now - fetched_at < INNERTUBE_CONFIG_TTL:
            return {"key": cached_key, "client_version": cached_version}

    watch_url = f"https://www.youtube.com/watch?v={video_id}&hl=en&gl=US"
    resp = requests.get(
        watch_url,
        headers={"User-Agent": APP_USER_AGENT},
        timeout=12,
    )
    resp.raise_for_status()
    html = resp.text

    key_match = re.search(r'"INNERTUBE_API_KEY":"([^"]+)"', html)
    version_match = re.search(r'"INNERTUBE_CLIENT_VERSION":"([^"]+)"', html)
    if not key_match or not version_match:
        raise RuntimeError("Could not read YouTube's public InnerTube client settings")

    config = {
        "key": key_match.group(1),
        "client_version": version_match.group(1),
    }
    with _config_lock:
        _config_cache.update(config)
        _config_cache["fetched_at"] = now
    return config


def _innertube_context(client_version: str) -> Dict[str, Any]:
    return {
        "client": {
            "hl": "en",
            "gl": "US",
            "clientName": "WEB",
            "clientVersion": client_version,
        }
    }


def extract_video_id(url_or_id: str) -> Optional[str]:
    """
    Extracts the 11-character YouTube video ID from various URL formats or returns raw ID.
    Supports:
      - https://www.youtube.com/watch?v=VIDEO_ID
      - https://youtu.be/VIDEO_ID
      - https://www.youtube.com/shorts/VIDEO_ID
      - https://www.youtube.com/embed/VIDEO_ID
      - https://m.youtube.com/watch?v=VIDEO_ID
      - Raw 11-char ID
    """
    if not url_or_id:
        return None
    url_or_id = url_or_id.strip()

    # Raw 11-character ID
    if re.fullmatch(r"[a-zA-Z0-9_-]{11}", url_or_id):
        return url_or_id

    patterns = [
        r"(?:v=|\/v\/|youtu\.be\/|\/embed\/|\/shorts\/|\?v=)([a-zA-Z0-9_-]{11})",
        r"[?&]v=([a-zA-Z0-9_-]{11})",
    ]
    for pattern in patterns:
        match = re.search(pattern, url_or_id)
        if match:
            return match.group(1)

    # Parse query params if standard URL
    try:
        parsed = urllib.parse.urlparse(url_or_id)
        query = urllib.parse.parse_qs(parsed.query)
        if "v" in query and len(query["v"][0]) == 11:
            return query["v"][0]
        parts = [p for p in parsed.path.split("/") if p]
        if parts:
            last = parts[-1]
            if len(last) == 11 and re.fullmatch(r"[a-zA-Z0-9_-]{11}", last):
                return last
    except Exception:
        pass

    return None


def csv_safe(value: Any) -> str:
    """
    Neutralizes spreadsheet formula injection (CSV injection) in exported values.

    Cells beginning with ``=``, ``+``, ``-``, a tab or a carriage return can be
    interpreted as formulas by Excel/Sheets. Those are prefixed with an
    apostrophe. A leading ``@`` is normally just a YouTube handle and is kept
    intact unless it also contains formula-like characters.
    """
    if value is None:
        return ""
    text = str(value)
    if not text:
        return text

    if text[0] in ("=", "+", "-", "\t", "\r"):
        return "'" + text
    if text[0] == "@" and any(ch in text for ch in "()|!\"'"):
        return "'" + text
    return text


def get_video_info(url_or_id: str) -> Dict[str, Any]:
    """
    Fetches public video metadata (title, author, thumbnail) via YouTube oEmbed.
    Fast, reliable, and requires no API key.
    """
    video_id = extract_video_id(url_or_id)
    if not video_id:
        raise ValueError(f"Invalid YouTube URL or Video ID: '{url_or_id}'")

    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    oembed_url = f"https://www.youtube.com/oembed?url={watch_url}&format=json"

    try:
        resp = requests.get(oembed_url, timeout=8)
        if resp.status_code == 200:
            data = resp.json()
            return {
                "video_id": video_id,
                "watch_url": watch_url,
                "title": data.get("title", f"YouTube Video ({video_id})"),
                "uploader": data.get("author_name", "Unknown Channel"),
                "uploader_url": data.get("author_url", ""),
                "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
            }
    except Exception as exc:
        logger.debug("oEmbed lookup failed for %s: %s", video_id, exc)

    return {
        "video_id": video_id,
        "watch_url": watch_url,
        "title": f"YouTube Video ({video_id})",
        "uploader": "YouTube Creator",
        "uploader_url": "",
        "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
    }


def stream_comments(
    url_or_id: str,
    limit: Optional[int] = None,
    sort_by: int = 0,  # 0: Top comments (popular), 1: Newest first
    include_replies: bool = True,
    unique_users: bool = True,
    api_key: Optional[str] = None,
    stop_check: Optional[callable] = None,
) -> Generator[Dict[str, Any], None, None]:
    """
    Streams comments and extracted usernames from a YouTube video link.
    Yields parsed comment/user dictionary objects.
    """
    video_id = extract_video_id(url_or_id)
    if not video_id:
        raise ValueError(f"Could not parse valid YouTube Video ID from '{url_or_id}'")

    if api_key and api_key.strip():
        # Use official YouTube Data API v3
        yield from _stream_comments_api(
            video_id=video_id,
            api_key=api_key.strip(),
            limit=limit,
            sort_by=sort_by,
            include_replies=include_replies,
            unique_users=unique_users,
            stop_check=stop_check,
        )
    else:
        # Use YouTube's public InnerTube web endpoint
        yield from _stream_comments_innertube(
            video_id=video_id,
            limit=limit,
            sort_by=sort_by,
            include_replies=include_replies,
            unique_users=unique_users,
            stop_check=stop_check,
        )


def _search_dict(partial, key):
    """Recursively searches for key in nested dicts/lists."""
    if isinstance(partial, dict):
        for k, v in partial.items():
            if k == key:
                yield v
            else:
                yield from _search_dict(v, key)
    elif isinstance(partial, list):
        for item in partial:
            yield from _search_dict(item, key)


def _extract_continuation_token(data: Dict[str, Any]) -> Optional[str]:
    """Extracts the next pagination token from an InnerTube response."""
    for ep in data.get("onResponseReceivedEndpoints", []):
        cmd = ep.get("appendContinuationItemsAction") or ep.get("reloadContinuationItemsCommand")
        if cmd:
            for item in cmd.get("continuationItems", []):
                cir = item.get("continuationItemRenderer", {})
                token = cir.get("continuationEndpoint", {}).get("continuationCommand", {}).get("token")
                if token:
                    return token
    for cir in _search_dict(data, "continuationItemRenderer"):
        token = cir.get("continuationEndpoint", {}).get("continuationCommand", {}).get("token")
        if token:
            return token
    return None


def _format_user_entry(
    author: str,
    channel_id: str,
    text: str,
    time_str: str,
    votes: Any,
    photo: str,
    is_reply: bool,
    cid: str,
) -> Dict[str, Any]:
    author = (author or "").strip()
    clean_username = author.lstrip("@").strip()
    channel_id = (channel_id or "").strip()

    channel_url = f"https://www.youtube.com/channel/{channel_id}" if channel_id else ""
    if author.startswith("@"):
        profile_url = f"https://www.youtube.com/{author}"
    elif clean_username:
        profile_url = f"https://www.youtube.com/@{clean_username}"
    else:
        profile_url = channel_url

    return {
        "cid": cid,
        "author": author if author.startswith("@") else f"@{author}" if author else "@unknown",
        "username": clean_username or "unknown",
        "channel_id": channel_id,
        "channel_url": channel_url,
        "profile_url": profile_url,
        "photo": photo or "",
        "text": text or "",
        "time": time_str or "",
        "likes": str(votes) if votes is not None else "0",
        "is_reply": bool(is_reply),
    }


def _stream_comments_innertube(
    video_id: str,
    limit: Optional[int],
    sort_by: int,
    include_replies: bool,
    unique_users: bool,
    stop_check: Optional[callable] = None,
) -> Generator[Dict[str, Any], None, None]:
    """
    Extraction engine for YouTube's public InnerTube web endpoint.
    Supports both the modern commentEntityPayload and legacy commentRenderer
    structures.
    """
    session = requests.Session()
    session.headers.update(HEADERS)

    config = _discover_innertube_config(video_id)
    next_url = f"{INNERTUBE_BASE_URL}?key={config['key']}"
    context = _innertube_context(config["client_version"])

    # 1. Initial request to resolve comments section continuation token
    init_payload = {
        "context": context,
        "videoId": video_id
    }

    try:
        r1 = session.post(next_url, json=init_payload, timeout=12)
        if r1.status_code != 200:
            raise RuntimeError(f"YouTube InnerTube request failed (HTTP {r1.status_code})")
        d1 = r1.json()
    except Exception as exc:
        raise RuntimeError(f"Failed to connect to YouTube: {exc}") from exc

    init_token = None
    for sec in _search_dict(d1, "itemSectionRenderer"):
        if sec.get("sectionIdentifier") == "comment-item-section":
            for c in _search_dict(sec, "continuationCommand"):
                if "token" in c:
                    init_token = c["token"]
                    break
        if init_token:
            break

    if not init_token:
        # Check if comments are turned off
        return

    # 2. Fetch the comments payload
    try:
        r2 = session.post(next_url, json={"context": context, "continuation": init_token}, timeout=12)
        if r2.status_code != 200:
            return
        current_data = r2.json()
    except Exception:
        return

    # Check for sort options (0: Top, 1: Newest)
    sub_menus = list(_search_dict(current_data, "sortFilterSubMenuRenderer"))
    if sub_menus:
        menu_items = sub_menus[0].get("subMenuItems", [])
        if sort_by < len(menu_items):
            target = menu_items[sort_by]
            if not target.get("selected", False):
                stok = target.get("serviceEndpoint", {}).get("continuationCommand", {}).get("token")
                if stok:
                    try:
                        r_sort = session.post(next_url, json={"context": context, "continuation": stok}, timeout=12)
                        if r_sort.status_code == 200:
                            current_data = r_sort.json()
                    except Exception:
                        pass

    seen_identifiers: Set[str] = set()
    yielded_count = 0

    while current_data:
        if stop_check and stop_check():
            break

        # A. Modern YouTube Format (mutations -> commentEntityPayload)
        mutations = current_data.get("frameworkUpdates", {}).get("entityBatchUpdate", {}).get("mutations", [])
        for m in mutations:
            if stop_check and stop_check():
                break

            cep = m.get("payload", {}).get("commentEntityPayload")
            if not cep:
                continue

            props = cep.get("properties", {})
            reply_level = props.get("replyLevel", 0)
            is_reply = reply_level > 0
            if not include_replies and is_reply:
                continue

            author_info = cep.get("author", {})
            display_name = author_info.get("displayName", "")
            channel_id = author_info.get("channelId", "")
            avatar = author_info.get("avatarThumbnailUrl", "")

            user_key = channel_id or display_name.lower()
            if unique_users and user_key:
                if user_key in seen_identifiers:
                    continue
                seen_identifiers.add(user_key)

            toolbar = cep.get("toolbar", {})
            likes = toolbar.get("likeCountNotliked") or toolbar.get("likeCountLiked") or "0"

            entry = _format_user_entry(
                author=display_name,
                channel_id=channel_id,
                text=props.get("content", {}).get("content", ""),
                time_str=props.get("publishedTime", ""),
                votes=likes,
                photo=avatar,
                is_reply=is_reply,
                cid=props.get("commentId", ""),
            )

            yield entry
            yielded_count += 1
            if limit and yielded_count >= limit:
                return

        # B. Legacy Format Fallback (commentRenderer / commentThreadRenderer)
        for cr in _search_dict(current_data, "commentRenderer"):
            if stop_check and stop_check():
                break

            author = cr.get("authorText", {}).get("simpleText", "")
            author_endpoint = cr.get("authorEndpoint", {}).get("browseEndpoint", {})
            channel_id = author_endpoint.get("browseId", "")

            user_key = channel_id or author.lower()
            if unique_users and user_key:
                if user_key in seen_identifiers:
                    continue
                seen_identifiers.add(user_key)

            text_runs = cr.get("contentText", {}).get("runs", [])
            text = "".join([r.get("text", "") for r in text_runs])
            votes = cr.get("voteCount", {}).get("simpleText", "0")
            published = cr.get("publishedTimeText", {}).get("runs", [{}])[0].get("text", "")

            thumbs = cr.get("authorThumbnail", {}).get("thumbnails", [])
            photo = thumbs[-1]["url"] if thumbs else ""

            entry = _format_user_entry(
                author=author,
                channel_id=channel_id,
                text=text,
                time_str=published,
                votes=votes,
                photo=photo,
                is_reply=False,
                cid=cr.get("commentId", ""),
            )

            yield entry
            yielded_count += 1
            if limit and yielded_count >= limit:
                return

        # 3. Next page continuation token
        next_tok = _extract_continuation_token(current_data)
        if not next_tok:
            break

        try:
            r_next = session.post(next_url, json={"context": context, "continuation": next_tok}, timeout=12)
            if r_next.status_code != 200:
                break
            current_data = r_next.json()
        except Exception:
            break

        time.sleep(0.04)


def _stream_comments_api(
    video_id: str,
    api_key: str,
    limit: Optional[int],
    sort_by: int,
    include_replies: bool,
    unique_users: bool,
    stop_check: Optional[callable] = None,
) -> Generator[Dict[str, Any], None, None]:
    """Extracts comments using the official YouTube Data API v3 commentThreads endpoint."""
    seen_identifiers: Set[str] = set()
    yielded_count = 0
    next_page_token = None

    order_param = "relevance" if sort_by == 0 else "time"
    base_url = "https://www.googleapis.com/youtube/v3/commentThreads"

    while True:
        if stop_check and stop_check():
            break

        params = {
            "part": "snippet,replies" if include_replies else "snippet",
            "videoId": video_id,
            "maxResults": 100,
            "order": order_param,
            "key": api_key,
            "textFormat": "plainText",
        }
        if next_page_token:
            params["pageToken"] = next_page_token

        resp = requests.get(base_url, params=params, timeout=12)
        if resp.status_code != 200:
            error_msg = resp.text
            try:
                err_json = resp.json()
                error_msg = err_json.get("error", {}).get("message", error_msg)
            except Exception:
                pass
            raise RuntimeError(f"YouTube Data API error ({resp.status_code}): {error_msg}")

        data = resp.json()
        items = data.get("items", [])
        if not items:
            break

        for item in items:
            if stop_check and stop_check():
                break

            snippet = item.get("snippet", {}).get("topLevelComment", {}).get("snippet", {})
            author = snippet.get("authorDisplayName", "")
            channel_id = snippet.get("authorChannelId", {}).get("value", "")

            user_key = channel_id or author.lower()
            if not unique_users or user_key not in seen_identifiers:
                if unique_users and user_key:
                    seen_identifiers.add(user_key)

                entry = _format_user_entry(
                    author=author,
                    channel_id=channel_id,
                    text=snippet.get("textDisplay", ""),
                    time_str=snippet.get("publishedAt", ""),
                    votes=snippet.get("likeCount", 0),
                    photo=snippet.get("authorProfileImageUrl", ""),
                    is_reply=False,
                    cid=item.get("id", ""),
                )
                yield entry
                yielded_count += 1
                if limit and yielded_count >= limit:
                    return

            if include_replies and "replies" in item:
                reply_comments = item.get("replies", {}).get("comments", [])
                for reply in reply_comments:
                    if stop_check and stop_check():
                        break
                    r_snip = reply.get("snippet", {})
                    r_author = r_snip.get("authorDisplayName", "")
                    r_channel_id = r_snip.get("authorChannelId", {}).get("value", "")
                    r_user_key = r_channel_id or r_author.lower()

                    if not unique_users or r_user_key not in seen_identifiers:
                        if unique_users and r_user_key:
                            seen_identifiers.add(r_user_key)

                        r_entry = _format_user_entry(
                            author=r_author,
                            channel_id=r_channel_id,
                            text=r_snip.get("textDisplay", ""),
                            time_str=r_snip.get("publishedAt", ""),
                            votes=r_snip.get("likeCount", 0),
                            photo=r_snip.get("authorProfileImageUrl", ""),
                            is_reply=True,
                            cid=reply.get("id", ""),
                        )
                        yield r_entry
                        yielded_count += 1
                        if limit and yielded_count >= limit:
                            return

        next_page_token = data.get("nextPageToken")
        if not next_page_token:
            break
