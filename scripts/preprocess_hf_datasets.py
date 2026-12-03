"""Preprocesses Hugging Face LeetCode datasets into app JSON and Supabase SQL.

Datasets:
  1. newfacade/LeetCodeDataset (problems, descriptions, starter code, tests, solutions)
  2. cassanof/leetcode-solutions (community Python solutions ranked by upvotes/views)

Usage:
  Set HF_TOKEN in environment if downloading fresh parquet files, then run:
    python scripts/preprocess_hf_datasets.py --cache-dir <dir>
"""

import argparse
import json
import os
import re
import urllib.request
from pathlib import Path
from typing import Any

import pandas as pd

PARQUET_URLS = {
    "lcd_train.parquet": "https://huggingface.co/api/datasets/newfacade/LeetCodeDataset/parquet/default/train/0.parquet",
    "lcd_test.parquet": "https://huggingface.co/api/datasets/newfacade/LeetCodeDataset/parquet/default/test/0.parquet",
    "cass_train.parquet": "https://huggingface.co/api/datasets/cassanof/leetcode-solutions/parquet/default/train/0.parquet",
}


def download_if_needed(cache_dir: Path, hf_token: str | None) -> dict[str, Path]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    for name, url in PARQUET_URLS.items():
        target = cache_dir / name
        if not target.exists():
            headers = {"User-Agent": "MemoryStack-Preprocessor/1.0"}
            if hf_token:
                headers["Authorization"] = f"Bearer {hf_token}"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=180) as resp, open(target, "wb") as f:
                f.write(resp.read())
        paths[name] = target
    return paths


def clean_text(raw: Any) -> str:
    if raw is None:
        return ""
    s = str(raw).replace("\xa0", " ").replace("\r\n", "\n").replace("\r", "\n")
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def parse_problem_description(raw: Any) -> tuple[str, list[dict[str, str]], list[str]]:
    text = clean_text(raw)
    if not text:
        return "", [], []

    # Split out Constraints section if present
    constraints: list[str] = []
    body = text
    c_match = re.search(r"\n\s*Constraints:\s*\n", text, flags=re.IGNORECASE)
    if c_match:
        body = text[: c_match.start()].strip()
        c_raw = text[c_match.end() :].strip()
        # Drop trailing Follow-up from constraints list
        f_match = re.search(r"\n\s*Follow[- ]up:", c_raw, flags=re.IGNORECASE)
        if f_match:
            c_raw = c_raw[: f_match.start()].strip()
        for line in c_raw.split("\n"):
            item = re.sub(r"^\s*(?:[•*]|\-\s+)\s*", "", line).strip()
            if item:
                constraints.append(item[:240])
            if len(constraints) >= 8:
                break

    # Split out Examples section from statement
    ex_match = re.search(r"\n\s*Example\s*1\s*:", body, flags=re.IGNORECASE)
    if not ex_match:
        ex_match = re.search(r"\n\s*Example\s*:", body, flags=re.IGNORECASE)

    statement = body[: ex_match.start()].strip() if ex_match else body.strip()
    examples: list[dict[str, str]] = []

    if ex_match:
        ex_text = body[ex_match.start() :].strip()
        blocks = re.split(r"\n\s*Example(?:\s*\d+)?\s*:\s*\n?", ex_text, flags=re.IGNORECASE)
        for blk in blocks:
            blk = blk.strip()
            if not blk:
                continue
            in_m = re.search(r"Input:\s*(.+?)(?=\n\s*Output:|$)", blk, flags=re.DOTALL)
            out_m = re.search(
                r"Output:\s*(.+?)(?=\n\s*Explanation:|$)", blk, flags=re.DOTALL
            )
            exp_m = re.search(r"Explanation:\s*(.+)$", blk, flags=re.DOTALL)
            if in_m and out_m:
                ex_obj: dict[str, str] = {
                    "input": re.sub(r"\s+", " ", in_m.group(1)).strip()[:300],
                    "output": re.sub(r"\s+", " ", out_m.group(1)).strip()[:300],
                }
                if exp_m:
                    ex_obj["explanation"] = re.sub(r"\s+", " ", exp_m.group(1)).strip()[:300]
                examples.append(ex_obj)
            if len(examples) >= 3:
                break

    return statement[:2200], examples, constraints


def ensure_valid_starter_stub(raw_starter: Any) -> str:
    code = clean_text(raw_starter)
    if not code:
        return "class Solution:\n    def solve(self):\n        # Write your code here\n        pass"

    # Strip leading `# Definition for singly-linked list / binary tree` comment blocks
    lines = code.split("\n")
    while lines and lines[0].strip().startswith("#"):
        lines.pop(0)
    code = "\n".join(lines).strip()
    if not code:
        code = clean_text(raw_starter)

    # Collapse multi-line `def ...(\n ...\n ) -> ...:` onto a single clean signature line
    code = re.sub(
        r"def\s+([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*(->\s*[^:]+)?\s*:",
        lambda m: (
            f"def {m.group(1)}("
            + " ".join(m.group(2).split())
            + ")"
            + (f" {' '.join(m.group(3).split())}" if m.group(3) else "")
            + ":"
        ),
        code,
        count=1,
    )

    lines = code.split("\n")
    last_non_empty = ""
    for line in reversed(lines):
        if line.strip():
            last_non_empty = line.strip()
            break

    if last_non_empty.endswith(":"):
        indent = "        "
        m = re.search(r"->\s*([^:]+):", code)
        ret_type = m.group(1).strip() if m else ""
        default_ret = "pass"
        if "List[" in ret_type or "list[" in ret_type:
            default_ret = "return []"
        elif ret_type in ("int", "float"):
            default_ret = "return 0"
        elif ret_type == "bool":
            default_ret = "return False"
        elif ret_type == "str":
            default_ret = 'return ""'
        elif "Dict[" in ret_type or "dict[" in ret_type:
            default_ret = "return {}"
        elif "Optional[" in ret_type or ret_type == "None":
            default_ret = "return None"
        return f"{code}\n{indent}# Write your code here\n{indent}{default_ret}"

    return code


def parse_tests(raw_io: Any, examples: list[dict[str, str]]) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    cleaned: list[dict[str, str]] = []
    seen_inputs: set[str] = set()

    items: list[Any] = []
    if hasattr(raw_io, "tolist"):
        items = raw_io.tolist()
    elif isinstance(raw_io, list):
        items = raw_io
    elif isinstance(raw_io, str) and raw_io.strip():
        try:
            parsed = json.loads(raw_io)
            if isinstance(parsed, list):
                items = parsed
        except Exception:
            items = []

    for entry in items:
        if not isinstance(entry, dict):
            continue
        inp = clean_text(entry.get("input", ""))
        out = clean_text(entry.get("output", ""))
        if out == "True":
            out = "true"
        elif out == "False":
            out = "false"
        if not inp or not out or out == "None":
            continue
        if len(inp) > 260 or len(out) > 260:
            continue
        if inp in seen_inputs:
            continue
        seen_inputs.add(inp)
        cleaned.append({"input": inp, "expectedOutput": out})
        if len(cleaned) >= 8:
            break

    # Fall back to parsed examples if input_output had no usable entries
    if not cleaned:
        for ex in examples:
            inp = ex.get("input", "").strip()
            out = ex.get("output", "").strip()
            if inp and out and len(inp) <= 260 and len(out) <= 260:
                cleaned.append({"input": inp, "expectedOutput": out})

    visible = cleaned[:3]
    hidden = cleaned[3:8] if len(cleaned) > 3 else cleaned[:3]
    return visible, hidden


def clean_explanation(raw_response: Any, cass_title: str | None) -> str:
    parts: list[str] = []
    if cass_title and cass_title.strip():
        parts.append(cass_title.strip()[:140])
    resp = clean_text(raw_response)
    if resp:
        # Remove fenced code blocks to keep explanation concise
        no_code = re.sub(r"```[\s\S]*?```", "", resp).strip()
        # Keep first 2 non-empty paragraphs
        paras = [p.strip() for p in no_code.split("\n\n") if p.strip() and not p.strip().startswith("#")]
        if paras:
            summary = " ".join(paras[:2])
            summary = re.sub(r"\s+", " ", summary).strip()
            if summary:
                parts.append(summary[:420])
    return " — ".join(parts)[:520] if parts else ""


def load_existing_catalog(catalog_ts_path: Path) -> dict[str, dict[str, Any]]:
    raw = catalog_ts_path.read_text(encoding="utf-8")
    m = re.search(r"export const BUNDLED_PROBLEM_CATALOG[^=]*=\s*(\[[\s\S]*\]);", raw)
    if not m:
        return {}
    items = json.loads(m.group(1))
    by_slug: dict[str, dict[str, Any]] = {}
    for item in items:
        if item.get("platform") == "LeetCode" and item.get("slug"):
            by_slug[item["slug"].lower()] = item
    return by_slug


def sql_str(val: str | None) -> str:
    if val is None:
        return "NULL"
    return "'" + val.replace("'", "''") + "'"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", required=True, help="Directory to cache downloaded parquet files")
    parser.add_argument("--repo-root", default=".", help="MemoryStack repo root")
    args = parser.parse_args()

    repo = Path(args.repo_root).resolve()
    hf_token = os.environ.get("HF_TOKEN")
    paths = download_if_needed(Path(args.cache_dir), hf_token)

    df_lcd = pd.concat(
        [pd.read_parquet(paths["lcd_train.parquet"]), pd.read_parquet(paths["lcd_test.parquet"])],
        ignore_index=True,
    )
    df_cass = pd.read_parquet(paths["cass_train.parquet"])

    # Pick highest-upvoted community Python solution per slug
    df_cass_sorted = df_cass.sort_values(by=["upvotes", "views"], ascending=[False, False])
    best_cass: dict[str, dict[str, Any]] = {}
    for _, row in df_cass_sorted.iterrows():
        slug = clean_text(row.get("slug")).lower()
        code = clean_text(row.get("python_solutions"))
        if not slug or not code or slug in best_cass:
            continue
        if len(code) <= 4000:
            best_cass[slug] = {
                "code": code,
                "post_title": clean_text(row.get("post_title")),
                "title": clean_text(row.get("problem_title")).title(),
                "difficulty": clean_text(row.get("difficulty")),
                "number": str(row.get("number") or ""),
            }

    catalog_by_slug = load_existing_catalog(repo / "constants" / "catalogData.ts")

    details_map: dict[str, dict[str, Any]] = {}
    sql_rows: list[dict[str, Any]] = []

    for _, row in df_lcd.iterrows():
        slug = clean_text(row.get("task_id")).lower()
        if not slug:
            continue

        cat = catalog_by_slug.get(slug, {})
        cass = best_cass.get(slug, {})

        q_id = str(row.get("question_id") or cat.get("externalId") or "").strip()
        title = cat.get("title") or cass.get("title") or slug.replace("-", " ").title()
        diff = clean_text(row.get("difficulty")) or cat.get("difficulty") or "Medium"
        if diff not in ("Easy", "Medium", "Hard"):
            diff = "Medium"

        raw_tags = row.get("tags")
        tags = (
            [str(t).strip() for t in raw_tags.tolist() if str(t).strip()]
            if hasattr(raw_tags, "tolist")
            else (list(raw_tags) if isinstance(raw_tags, list) else [])
        )
        if not tags and cat.get("topics"):
            tags = list(cat["topics"])

        url = cat.get("url") or f"https://leetcode.com/problems/{slug}"
        statement, examples, constraints = parse_problem_description(row.get("problem_description"))
        starter_code = ensure_valid_starter_stub(row.get("starter_code"))
        visible_tests, hidden_tests = parse_tests(row.get("input_output"), examples)

        ref_sol = clean_text(row.get("completion")) or cass.get("code", "")
        if len(ref_sol) > 3500:
            ref_sol = ref_sol[:3500]
        explanation = clean_explanation(row.get("response"), cass.get("post_title"))
        entry_point = clean_text(row.get("entry_point"))

        details_map[slug] = {
            "t": title,
            "d": diff,
            "tp": tags[:4],
            "st": statement,
            "ex": examples,
            "c": constraints,
            "sc": starter_code,
            "vt": visible_tests,
            "ht": hidden_tests,
            "sol": ref_sol,
            "exp": explanation,
        }

        sql_rows.append(
            {
                "platform": "LeetCode",
                "external_id": q_id or None,
                "slug": slug,
                "title": title,
                "difficulty": diff,
                "topics": tags,
                "url": url,
                "statement": statement,
                "examples": examples,
                "constraints": constraints,
                "starter_code": {"python": starter_code},
                "visible_tests": visible_tests,
                "hidden_tests": hidden_tests,
                "reference_solution": ref_sol,
                "solution_explanation": explanation,
                "entry_point": entry_point,
                "dataset_source": "newfacade/LeetCodeDataset+cassanof/leetcode-solutions",
            }
        )

    # Also add any cassanof-only slugs missing from LeetCodeDataset
    for slug, cass in best_cass.items():
        if slug in details_map:
            continue
        cat = catalog_by_slug.get(slug, {})
        title = cat.get("title") or cass.get("title") or slug.replace("-", " ").title()
        diff = cat.get("difficulty") or cass.get("difficulty") or "Medium"
        if diff not in ("Easy", "Medium", "Hard"):
            diff = "Medium"
        tags = list(cat.get("topics") or [])
        url = cat.get("url") or f"https://leetcode.com/problems/{slug}"
        ref_sol = cass.get("code", "")
        explanation = cass.get("post_title", "")

        details_map[slug] = {
            "t": title,
            "d": diff,
            "tp": tags[:4],
            "st": f"Solve the LeetCode problem '{title}' ({', '.join(tags) or 'Algorithms'}).",
            "ex": [],
            "c": [],
            "sc": ensure_valid_starter_stub(""),
            "vt": [],
            "ht": [],
            "sol": ref_sol,
            "exp": explanation,
        }

        sql_rows.append(
            {
                "platform": "LeetCode",
                "external_id": cat.get("externalId") or cass.get("number") or None,
                "slug": slug,
                "title": title,
                "difficulty": diff,
                "topics": tags,
                "url": url,
                "statement": details_map[slug]["st"],
                "examples": [],
                "constraints": [],
                "starter_code": {"python": details_map[slug]["sc"]},
                "visible_tests": [],
                "hidden_tests": [],
                "reference_solution": ref_sol,
                "solution_explanation": explanation,
                "entry_point": "",
                "dataset_source": "cassanof/leetcode-solutions",
            }
        )

    # 1. Write bundled JSON for offline/mobile app
    details_path = repo / "constants" / "leetcodeDetails.json"
    details_path.write_text(json.dumps(details_map, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {details_path} with {len(details_map)} problems ({details_path.stat().st_size / 1024 / 1024:.2f} MB)")

    # 2. Write batched SQL seed chunks into cache_dir for live Supabase upsert
    sql_dir = Path(args.cache_dir) / "sql_batches"
    sql_dir.mkdir(parents=True, exist_ok=True)
    batch_size = 150
    batch_files: list[str] = []
    for idx in range(0, len(sql_rows), batch_size):
        chunk = sql_rows[idx : idx + batch_size]
        values_sql = []
        for r in chunk:
            topics_arr = (
                "ARRAY[" + ",".join(sql_str(t) for t in r["topics"]) + "]::text[]"
                if r["topics"]
                else "'{}'::text[]"
            )
            values_sql.append(
                "("
                + ", ".join(
                    [
                        sql_str(r["platform"]),
                        sql_str(r["external_id"]),
                        sql_str(r["slug"]),
                        sql_str(r["title"]),
                        sql_str(r["difficulty"]),
                        topics_arr,
                        sql_str(r["url"]),
                        "true",
                        sql_str(r["statement"]),
                        sql_str(json.dumps(r["examples"], ensure_ascii=False)) + "::jsonb",
                        sql_str(json.dumps(r["constraints"], ensure_ascii=False)) + "::jsonb",
                        sql_str(json.dumps(r["starter_code"], ensure_ascii=False)) + "::jsonb",
                        sql_str(json.dumps(r["visible_tests"], ensure_ascii=False)) + "::jsonb",
                        sql_str(json.dumps(r["hidden_tests"], ensure_ascii=False)) + "::jsonb",
                        sql_str(r["reference_solution"]),
                        sql_str(r["solution_explanation"]),
                        sql_str(r["entry_point"]),
                        sql_str(r["dataset_source"]),
                    ]
                )
                + ")"
            )

        stmt = (
            "INSERT INTO public.problem_catalog ("
            "platform, external_id, slug, title, difficulty, topics, url, is_active, "
            "statement, examples, constraints, starter_code, visible_tests, hidden_tests, "
            "reference_solution, solution_explanation, entry_point, dataset_source"
            ") VALUES\n"
            + ",\n".join(values_sql)
            + "\nON CONFLICT (platform, slug) DO UPDATE SET\n"
            "  external_id = COALESCE(EXCLUDED.external_id, public.problem_catalog.external_id),\n"
            "  title = EXCLUDED.title,\n"
            "  difficulty = EXCLUDED.difficulty,\n"
            "  topics = CASE WHEN array_length(EXCLUDED.topics, 1) > 0 THEN EXCLUDED.topics ELSE public.problem_catalog.topics END,\n"
            "  url = EXCLUDED.url,\n"
            "  statement = EXCLUDED.statement,\n"
            "  examples = EXCLUDED.examples,\n"
            "  constraints = EXCLUDED.constraints,\n"
            "  starter_code = EXCLUDED.starter_code,\n"
            "  visible_tests = EXCLUDED.visible_tests,\n"
            "  hidden_tests = EXCLUDED.hidden_tests,\n"
            "  reference_solution = EXCLUDED.reference_solution,\n"
            "  solution_explanation = EXCLUDED.solution_explanation,\n"
            "  entry_point = EXCLUDED.entry_point,\n"
            "  dataset_source = EXCLUDED.dataset_source,\n"
            "  updated_at = now();\n"
        )
        b_path = sql_dir / f"batch_{idx // batch_size:03d}.sql"
        b_path.write_text(stmt, encoding="utf-8")
        batch_files.append(str(b_path))

    print(f"Generated {len(batch_files)} SQL upsert batches in {sql_dir}")


if __name__ == "__main__":
    main()
