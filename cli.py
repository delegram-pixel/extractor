"""
CLI interface for YouTube Comment Username Extractor.
Extract usernames from any YouTube video directly in your terminal.
"""

import argparse
import csv
import json
import os
import sys
import time
from typing import List, Dict, Any

# Ensure Windows terminal doesn't crash on UTF-8 characters
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from extractor import csv_safe, extract_video_id, get_video_info, stream_comments


def print_banner():
    banner = r"""
===========================================================
  YouTube Comment Username Extractor (CLI Mode)
===========================================================
"""
    print(banner)


def save_to_csv(filepath: str, users: List[Dict[str, Any]]):
    fieldnames = [
        "author",
        "username",
        "channel_id",
        "profile_url",
        "likes",
        "is_reply",
        "time",
        "text",
    ]
    with open(filepath, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        for u in users:
            writer.writerow({key: csv_safe(u.get(key, "")) for key in fieldnames})


def save_to_json(filepath: str, users: List[Dict[str, Any]]):
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(users, f, indent=2, ensure_ascii=False)


def save_to_txt(filepath: str, users: List[Dict[str, Any]], strip_at: bool = False):
    with open(filepath, "w", encoding="utf-8") as f:
        for u in users:
            name = u.get("username") if strip_at else u.get("author")
            f.write(f"{name}\n")


def main():
    parser = argparse.ArgumentParser(
        description="Extract usernames and handles from any YouTube video comment section."
    )
    parser.add_argument("url", help="YouTube video URL, short link, or 11-char Video ID")
    parser.add_argument(
        "-l", "--limit",
        type=int,
        default=100,
        help="Max number of usernames to extract (0 for unlimited, default: 100)"
    )
    parser.add_argument(
        "-s", "--sort",
        choices=["top", "newest"],
        default="top",
        help="Comment sort order: 'top' (popular) or 'newest' (default: top)"
    )
    parser.add_argument(
        "--no-unique",
        dest="unique",
        action="store_false",
        help="Do not deduplicate; include multiple comments from the same user"
    )
    parser.set_defaults(unique=True)
    parser.add_argument(
        "--no-replies",
        dest="replies",
        action="store_false",
        help="Exclude replies (only top-level comments)"
    )
    parser.set_defaults(replies=True)
    parser.add_argument(
        "-o", "--output",
        type=str,
        default=None,
        help="Output file path (.csv, .json, or .txt). If omitted, displays to console."
    )
    parser.add_argument(
        "--raw",
        action="store_true",
        help="Output raw usernames only to stdout (one per line, ideal for piping)"
    )
    parser.add_argument(
        "--api-key",
        type=str,
        default=None,
        help="Optional YouTube Data API v3 key"
    )

    args = parser.parse_args()

    video_id = extract_video_id(args.url)
    if not video_id:
        print(f"Error: Could not extract a valid YouTube Video ID from '{args.url}'.", file=sys.stderr)
        sys.exit(1)

    limit = None if args.limit <= 0 else args.limit
    sort_by = 0 if args.sort == "top" else 1

    if not args.raw:
        print_banner()
        print(f"[*] Target Video ID: {video_id}")
        try:
            info = get_video_info(video_id)
            print(f"[*] Title:   {info['title']}")
            print(f"[*] Channel: {info['uploader']}")
        except Exception as e:
            print(f"[!] Warning: Could not fetch video metadata: {e}")

        print(f"[*] Mode:    {'Unique usernames' if args.unique else 'All comments'}")
        print(f"[*] Sort:    {args.sort.capitalize()} first")
        print(f"[*] Replies: {'Included' if args.replies else 'Excluded'}")
        print(f"[*] Limit:   {limit if limit else 'Unlimited'}")
        print("-" * 59)
        print("[*] Fetching comments and extracting usernames...")

    users: List[Dict[str, Any]] = []
    start_time = time.time()

    try:
        for user in stream_comments(
            url_or_id=video_id,
            limit=limit,
            sort_by=sort_by,
            include_replies=args.replies,
            unique_users=args.unique,
            api_key=args.api_key,
        ):
            users.append(user)
            if args.raw:
                print(user["author"])
            else:
                idx = len(users)
                author = user["author"].ljust(25)
                channel = user["channel_id"].ljust(24)
                likes = f"Likes: {user['likes']}".ljust(14)
                reply_flag = "[Reply]" if user["is_reply"] else "[Top]"
                print(f" {idx:4d} | {author} | {channel} | {likes} | {reply_flag}")

    except KeyboardInterrupt:
        if not args.raw:
            print("\n[!] Extraction cancelled by user.")
    except Exception as exc:
        print(f"\n[!] Error during extraction: {exc}", file=sys.stderr)
        if not users:
            sys.exit(1)

    elapsed = time.time() - start_time

    if not args.raw:
        print("-" * 59)
        print(f"[+] Extracted {len(users)} usernames in {elapsed:.2f}s ({len(users)/(elapsed or 1):.1f} users/s)")

        if args.output:
            out_path = os.path.abspath(args.output)
            ext = os.path.splitext(out_path)[1].lower()
            if ext == ".csv":
                save_to_csv(out_path, users)
            elif ext == ".json":
                save_to_json(out_path, users)
            else:
                save_to_txt(out_path, users)
            print(f"[+] Successfully saved {len(users)} records to: {out_path}")


if __name__ == "__main__":
    main()
